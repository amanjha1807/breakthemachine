import { api } from '../api.js';
import { h, icon, busy, toast, alertBox, empty, pct, ci } from '../dom.js';
import { rateBars } from '../charts.js';
import { onLeave } from '../app.js';
import { replayVerifier } from '../replay.js';

const metricTile = (label, r, note) => h('div.card.stat', h('div.label', label), h('div.value', r ? pct(r.rate, 1) : '–'), h('div.foot', r ? `95% CI ${ci(r)} · n = ${r.n}` : note ?? 'Not measured yet'));

export async function proofPage({ el, meta }) {
  el.append(h('div.page-head', h('div', h('h1', 'Benchmarks & reproduce'),
    h('p.sub', 'A claim without evidence does not count. These are the measured catch rates of our own verifiers on labelled data with known answers, each with a 95% confidence interval and the SHA-256 of the dataset that produced it.'))));
  const body = h('div.stack', h('div.card.card-pad', h('div.skeleton')));
  el.append(body);
  let timer;
  onLeave(() => clearTimeout(timer));

  async function load() {
    const d = await api('/benchmarks');
    body.replaceChildren(codeCard(d.code), verifierCard('factuality', d.factuality, d.job, meta, load), verifierCard('citations', d.citations, d.job, meta, load), reproduceCard());
    if (d.job.running) timer = setTimeout(load, 3000);
  }
  await load();
}

function codeCard(r) {
  const missed = r.records.filter(x => x.vulnerable && !x.caught);
  const alarms = r.records.filter(x => !x.vulnerable && x.falseAlarm);
  return h('div.card',
    h('div.card-head', h('h2', 'Code security auditor'), h('span.badge.good', icon('check'), 'Measured live just now'),
      h('span.sub', `${r.vulnerable} vulnerable + ${r.clean} clean snippets · offline, no API key`)),
    h('div.card-body',
      h('div.grid.g3', metricTile('Catch rate (expected CWE found)', r.catchRate), metricTile('False-positive rate (clean code flagged)', r.falsePositiveRate), metricTile('Precision (flags that were real)', r.precision)),
      h('div.mt', rateBars([
        { label: 'Catch rate', ...r.catchRate },
        { label: 'False-positive rate', ...r.falsePositiveRate, color: 'var(--series-2)' },
      ], { label: 'Rate' })),
      h('details.mt', h('summary', `Per-snippet results (${missed.length} missed, ${alarms.length} false alarms)`),
        h('div.table-wrap.mt-s', h('table', h('thead', h('tr', h('th', 'Snippet'), h('th', 'Language'), h('th', 'Expected'), h('th', 'Found'), h('th', 'Result'))),
          h('tbody', r.records.map(x => h('tr', h('td', h('code', x.id)), h('td', x.language), h('td', x.expectCwe ?? 'clean'), h('td.small', x.found.join(', ') || '–'),
            h('td', x.vulnerable ? (x.caught ? h('span.pass', 'Caught') : h('span.fail', 'Missed')) : x.falseAlarm ? h('span.fail', 'False alarm') : h('span.pass', 'Clean')))))))),
      h('p.tiny.muted.mt', `Auditor ${r.auditorVersion} · dataset SHA-256 ${r.datasetSha256}`),
      h('p.small.muted.mt-s', 'Honest limit: this benchmark was written by our team. It shows the scanner works on common AI-code mistakes; a public benchmark (e.g. OWASP Benchmark) is the next step.')));
}

const VERIFIER = {
  factuality: ['Hallucination detector', 'Short texts, some with one planted factual error. Caught = the planted error is marked Contradicted.'],
  citations: ['Citation verifier', 'Real and fabricated citations. Caught = a fake or non-supporting link is flagged.'],
};

function verifierCard(set, r, job, meta, reload) {
  const [title, about] = VERIFIER[set];
  const running = job.running && job.set === set;
  const btn = h('button.btn.secondary.sm', { disabled: !meta?.judge.configured || job.running }, icon('play'), r ? 'Measure again' : 'Run benchmark');
  btn.addEventListener('click', async () => {
    busy(btn, true, 'Starting…');
    try {
      await api('/benchmarks/verifier', { method: 'POST', body: { set } });
      toast(`${title} benchmark started.`);
      reload();
    } catch (err) {
      toast(err.message, 'error');
      busy(btn, false);
    }
  });
  return h('div.card',
    h('div.card-head', h('h2', title), h('span.sub', about), h('div.right', btn)),
    h('div.card-body',
      running ? h('div.stack', { style: { gap: '6px' } }, h('div.row', h('span.spinner'), h('b', `Measuring… ${job.done} of ${job.total || '?'} items`)),
        h('div.progress', h('span', { style: { width: `${job.total ? (job.done / job.total) * 100 : 3}%` } }))) : null,
      job.error && job.set === null && !running ? alertBox('critical', 'Last benchmark failed', job.error) : null,
      !meta?.judge.configured ? alertBox('warning', null, 'Needs the judge model. Measured with a real judge, then the result file is saved in api/results/.') : null,
      r ? h('div', { class: running ? 'mt' : '' },
        h('div.grid.g3', metricTile('Catch rate', r.catchRate), metricTile('False-positive rate', r.falsePositiveRate), metricTile('Precision', r.precision)),
        h('p.tiny.muted.mt', `Judge ${r.judgeModel || '–'} · prompt v${r.promptVersion} · ${r.items} items · ${new Date(r.generatedAt).toLocaleString()} · dataset SHA-256 ${r.datasetSha256}`),
        /mock/i.test(r.judgeModel ?? '') ? h('div.mt-s', alertBox('warning', 'Test numbers only', 'These were measured with the mock judge used for local testing. Re-run with a real judge model before publishing.')) : null)
        : running ? null : empty('flask', 'Not measured yet', 'Click "Run benchmark" (uses the judge model, about 1 to 3 minutes).')));
}

function reproduceCard() {
  const step = (n, t, cmd) => h('div', h('div.row', h('span.badge.info', n), h('b', t)), cmd ? h('pre.card.card-pad.mt-s.mono', { style: { overflowX: 'auto', margin: '8px 0 0' } }, cmd) : null);
  return h('div.card', { id: 'verify' },
    h('div.card-head', h('h2', 'Verify replay file'), h('span.sub', 'Reproduce any red-team number yourself')),
    h('div.card-body.stack',
      h('p.small.muted', 'Open a finished run, click "Export replay file", then upload it here. The server rebuilds every question from the seed, checks the dataset fingerprint and re-grades the stored answers. No AI model is called and nothing is saved. Judges can use the public page at /#/replay without an account.'),
      replayVerifier(),
      h('details.mt',
        h('summary.small', h('b', 'Prefer to check offline? Use the command line')),
        h('div.stack.mt',
          step(1, 'Save exported replay files in api/runs/.'),
          step(2, 'Re-check them offline: no API key, no cost.', 'cd api\nnpm install\nnpm run reproduce'),
          step(3, 'Re-measure the code auditor yourself:', 'npm run measure code')))));
}
