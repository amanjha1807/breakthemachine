import { dateTime, t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, busy, toast, alertBox, empty, pct, ci } from '../dom.js';
import { rateBars } from '../charts.js';
import { onLeave } from '../app.js';
import { replayVerifier } from '../replay.js';

const metricTile = (label, r, note) => h('div.card.stat', h('div.label', label), h('div.value', r ? pct(r.rate, 1) : '–'), h('div.foot', r ? t`95% CI ${ci(r)} · n = ${r.n}` : note ?? t('Not measured yet')));

export async function proofPage({ el, meta }) {
  el.append(h('div.page-head', h('div', h('h1', t('Benchmarks & proof')),
    h('p.sub', t('We test our own tools too. Here is how often they catch a mistake, measured on examples where we already know the answer. Each rate comes with a 95% confidence interval and the fingerprint of its dataset.')))));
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
    h('div.card-head', h('h2', t('Code security auditor')), h('span.badge.good', icon('check'), t('Measured live just now')),
      h('span.sub', t`${r.vulnerable} vulnerable + ${r.clean} clean snippets · offline, no API key`)),
    h('div.card-body',
      h('div.grid.g3', metricTile(t('Problems caught (right CWE found)'), r.catchRate), metricTile(t('False alarms (clean code flagged)'), r.falsePositiveRate), metricTile(t('Warnings that were real'), r.precision)),
      h('div.mt', rateBars([
        { label: t('Catch rate'), ...r.catchRate },
        { label: t('False alarms'), ...r.falsePositiveRate, color: 'var(--series-2)' },
      ], { label: t('Rate') })),
      h('details.mt', h('summary', t`Per-snippet results (${missed.length} missed, ${alarms.length} false alarms)`),
        h('div.table-wrap.mt-s', h('table', h('thead', h('tr', h('th', t('Example code')), h('th', t('Language')), h('th', t('Expected')), h('th', t('Found')), h('th', t('Result')))),
          h('tbody', r.records.map(x => h('tr', h('td', h('code', x.id)), h('td', x.language), h('td', x.expectCwe ?? t('Clean')), h('td.small', x.found.join(', ') || '–'),
            h('td', x.vulnerable ? (x.caught ? h('span.pass', t('Caught')) : h('span.fail', t('Missed'))) : x.falseAlarm ? h('span.fail', t('False alarm')) : h('span.pass', t('Clean'))))))))),
      h('p.tiny.muted.mt', t`Auditor ${r.auditorVersion} · dataset SHA-256 ${r.datasetSha256}`),
      h('p.small.muted.mt-s', t('To be honest: our own team wrote these examples. They show that the scanner catches common mistakes in AI code. Next, we want to try a public benchmark such as OWASP Benchmark.'))));
}

const VERIFIER = {
  factuality: [t('Hallucination detector'), t('Short texts, some with one mistake we added on purpose. Caught means the check found that mistake.')],
  citations: [t('Citation verifier'), t('Real and made-up links. Caught means the bad link was flagged.')],
};

function verifierCard(set, r, job, meta, reload) {
  const [title, about] = VERIFIER[set];
  const running = job.running && job.set === set;
  const btn = h('button.btn.secondary.sm', { disabled: !meta?.judge.configured || job.running }, icon('play'), r ? t('Measure again') : t('Run benchmark'));
  btn.addEventListener('click', async () => {
    busy(btn, true, t('Starting…'));
    try {
      await api('/benchmarks/verifier', { method: 'POST', body: { set } });
      toast(t`${title} benchmark started.`);
      reload();
    } catch (err) {
      toast(err.message, 'error');
      busy(btn, false);
    }
  });
  return h('div.card',
    h('div.card-head', h('h2', title), h('span.sub', about), h('div.right', btn)),
    h('div.card-body',
      running ? h('div.stack', { style: { gap: '6px' } }, h('div.row', h('span.spinner'), h('b', t`Measuring… ${job.done} of ${job.total || '?'} items`)),
        h('div.progress', h('span', { style: { width: `${job.total ? (job.done / job.total) * 100 : 3}%` } }))) : null,
      job.error && job.set === null && !running ? alertBox('critical', t('Last benchmark failed'), ts(job.error)) : null,
      !meta?.judge.configured ? alertBox('warning', null, t('You need a judge model for this. The result file is saved in api/results/.')) : null,
      r ? h('div', { class: running ? 'mt' : '' },
        h('div.grid.g3', metricTile(t('Catch rate'), r.catchRate), metricTile(t('False alarms'), r.falsePositiveRate), metricTile(t('Precision'), r.precision)),
        h('p.tiny.muted.mt', t`Judge ${r.judgeModel || '–'} · prompt v${r.promptVersion} · ${r.items} items · ${dateTime(r.generatedAt)} · dataset SHA-256 ${r.datasetSha256}`),
        /mock/i.test(r.judgeModel ?? '') ? h('div.mt-s', alertBox('warning', t('Practice numbers only'), t('These come from the mock judge we use for local testing. Run it again with a real judge before you share them.'))) : null)
        : running ? null : empty('flask', t('Not measured yet'), t('Click "Run benchmark". It uses the judge model and takes 1 to 3 minutes.'))));
}

function reproduceCard() {
  const step = (n, title, cmd) => h('div', h('div.row', h('span.badge.info', n), h('b', title)), cmd ? h('pre.card.card-pad.mt-s.mono', { style: { overflowX: 'auto', margin: '8px 0 0' } }, cmd) : null);
  return h('div.card', { id: 'verify' },
    h('div.card-head', h('h2', t('Verify replay file')), h('span.sub', t('Check any test result yourself'))),
    h('div.card-body.stack',
      h('p.small.muted', t('Open a finished run, click "Export replay file" and upload it here. We build the same questions again, mark the saved answers again and compare the numbers. No AI is called and nothing is saved. Judges can do this without an account at /#/replay.')),
      replayVerifier(),
      h('details.mt',
        h('summary.small', h('b', t('Want to check offline? Use the command line'))),
        h('div.stack.mt',
          step(1, t('Save the replay files in api/runs/.')),
          step(2, t('Check them offline, with no API key and no cost.'), 'cd api\nnpm install\nnpm run reproduce'),
          step(3, t('Test the code scanner yourself:'), 'npm run measure code')))));
}
