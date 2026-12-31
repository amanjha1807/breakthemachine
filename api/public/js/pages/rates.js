import { dateTime, t, ts } from '../i18n.js';
import { api, download } from '../api.js';
import { h, icon, busy, toast, alertBox, empty, pct, ci, when, statusBadge } from '../dom.js';
import { go, onLeave } from '../app.js';
import { richText } from '../richtext.js';

const markerName = m => (m.scoring === 'judge' ? t`AI judge ${ts(m.judge?.label ?? '')}` : t('Built-in rules'));
const waiting = m => m.status === 'queued' || m.status === 'processing';

// Break rate (how often the model fails) and catch rate (how many known failures our
// marking finds), measured together on one fixed benchmark. See src/bench/rates.js.
export async function ratesPage({ el, params }) {
  const [id] = params;
  let stopped = false;
  let timer;
  onLeave(() => { stopped = true; clearTimeout(timer); });

  el.append(h('div.page-head', h('div', h('h1', t('Catch rate & break rate')),
    h('p.sub', t('Break rate: how often the AI model gets it wrong. Catch rate: how many wrong answers our checker finds. Both are measured in one go, on the same fixed questions.')))));
  const holder = h('div.stack', h('div.card.card-pad', h('div.skeleton')));
  el.append(holder);
  const { targets, judges } = await api('/redteam/suites');
  const result = h('div.stack');
  const history = h('div');
  holder.replaceChildren(startForm(targets, judges), result, history);

  let shown = null;
  async function refresh() {
    clearTimeout(timer);
    const { items } = await api('/rates');
    if (stopped) return;
    const wanted = id ?? items[0]?._id;
    if (!wanted) result.replaceChildren(h('div.card.card-pad', empty('gauge', t('Nothing measured yet'), t('Pick a model above. You will see both numbers here.'))));
    else {
      const status = items.find(m => m._id === wanted)?.status;
      if (!shown || shown.status !== status) {
        shown = await api(`/rates/${wanted}`);
        if (stopped) return;
        result.replaceChildren(...resultCards(shown));
      }
    }
    history.replaceChildren(items.length ? historyCard(items, wanted) : '');
    if (items.some(waiting)) timer = setTimeout(() => refresh().catch(fail), 2500);
  }
  const fail = err => { if (!stopped) result.replaceChildren(alertBox('critical', null, err.message)); };
  await refresh();
}

async function start(button, body) {
  busy(button, true, t('Starting…'));
  try {
    const { id } = await api('/rates', { method: 'POST', body });
    go(`/rates/${id}`);
  } catch (err) {
    toast(err.message, 'error');
    busy(button, false);
  }
}

function startForm(targets, judges) {
  const model = h('select', { id: 'rates-model' }, targets.map(x => h('option', { value: x.id }, x.label)));
  const marker = h('select', { id: 'rates-marker' }, h('option', { value: '' }, t('Built-in rules')), judges.map(j => h('option', { value: j.id }, t`AI judge ${ts(j.label)}`)));
  const cost = h('p.small.muted.mt-s');
  const say = () => {
    cost.textContent = marker.value
      ? t('Uses about 40 requests of the model and 24 or more of the judge. On a free plan this can take several minutes.')
      : t('Uses about 40 requests of the model. Our rules mark the answers for free. On a free plan this can take a few minutes.');
    warn.hidden = !marker.value || marker.value !== model.value;
  };
  const warn = h('div.mt-s', { hidden: true }, alertBox('warning', null, t('This model would mark its own answers. Pick another judge for a fair result.')));
  for (const s of [model, marker]) s.addEventListener('change', say);
  say();
  const btn = h('button.btn', { type: 'button', disabled: !targets.length }, icon('play'), t('Measure both'));
  btn.addEventListener('click', () => start(btn, { targetId: model.value, ...(marker.value ? { judgeId: marker.value } : {}) }));
  return h('div.card.card-pad',
    h('div.form-row',
      h('label.field', { for: 'rates-model' }, t('Model to test'), model),
      h('label.field', { for: 'rates-marker' }, t('Who marks the answers?'), marker),
      h('div', { style: { alignSelf: 'end' } }, btn)),
    targets.length ? [cost, warn] : h('p.small.mt-s', h('a', { href: '#/models' }, t('Connect your own LLM'))));
}

const tile = (label, r, says) => h('div.card.stat', h('div.label', label), h('div.value', pct(r.rate, 1)), h('div.foot', says), h('div.foot', t`95% CI ${ci(r)}`));

function resultCards(m) {
  const name = m.target?.label ?? m.targetId;
  if (waiting(m)) {
    return [h('div.card.card-pad', h('div.row', h('span.spinner'), h('b', t`Measuring ${name}…`)),
      h('p.small.muted.mt-s', t('The model answers 40 questions. Then the checker marks them, together with 80 answers whose truth we already know.')))];
  }
  if (m.status === 'failed') return [alertBox('critical', t('This measurement failed'), ts(m.error) ?? t('Unknown error'))];
  const x = m.metrics;
  const again = h('button.btn.secondary', { type: 'button' }, icon('refresh'), t('Measure again'));
  again.addEventListener('click', () => start(again, { targetId: m.targetId, ...(m.scoring === 'judge' ? { judgeId: m.judge.id } : {}) }));
  const head = h('div.card-head', h('h2', name), h('span.sub', t`Marked by ${markerName(m)}`), h('span.sub', dateTime(m.createdAt)),
    h('div.right.row', again,
      h('button.btn.secondary', { type: 'button', onclick: () => download(`/rates/${m._id}/export`, `rates-${m._id}.json`).catch(e => toast(e.message, 'error')) }, icon('download'), t('Export replay file'))));

  return [
    h('div.card', head, h('div.card-body',
      h('div.grid.g3',
        tile(t('Break rate'), x.breakRate, t`${x.breaks} of ${x.breakRate.n} model answers failed`),
        tile(t('Catch rate'), x.catchRate, t`${x.caught} of ${x.failing} known wrong answers caught`),
        tile(t('False alarms'), x.falseAlarmRate, t`${x.falseAlarms} of ${x.passing} known good answers marked wrong`)),
      x.noAnswer ? h('div.mt', alertBox('warning', null, t`${x.noAnswer} answers were blank. They are not counted in the break rate.`)) : null,
      x.noVerdict + x.unclear ? h('div.mt', alertBox('warning', null, t`The judge could not decide on ${x.noVerdict + x.unclear} answers. A known wrong answer without a decision counts as missed.`)) : null,
      x.missed + x.falseAlarms ? h('p.small.mt', t('Read them together: the break rate is only as good as the checker. Missed answers make it look too low, false alarms make it look too high.')) : null,
      truthTable(x))),
    suiteCard(x),
    mistakesCard(m),
    repeatCard(m),
  ];
}

// The two halves of the ground truth, and what the marking said about each.
const truthTable = x => h('div.mt', h('h3', t('How the checker did on answers we already know')),
  h('div.table-wrap.mt-s', h('table',
    h('thead', h('tr', h('th', t('The truth')), h('th.num', t('Marked wrong')), h('th.num', t('Not marked wrong')), h('th.num', t('Total')))),
    h('tbody',
      h('tr', h('td', h('b', t('Really wrong'))), h('td.num', h('span.pass', t`${x.caught} caught`)), h('td.num', h('span', { class: x.missed ? 'fail' : '' }, t`${x.missed} missed`)), h('td.num', x.failing)),
      h('tr', h('td', h('b', t('Really good'))), h('td.num', h('span', { class: x.falseAlarms ? 'fail' : '' }, t`${x.falseAlarms} false alarms`)), h('td.num', h('span.pass', t`${x.passing - x.falseAlarms} right`)), h('td.num', x.passing))))));

const of = (a, b) => `${a} / ${b}`;
const suiteCard = x => h('div.card', h('div.card-head', h('h2', t('Test by test')), h('span.sub', t('Only 5 questions per test, so look at the totals first.'))),
  h('div.table-wrap', h('table',
    h('thead', h('tr', h('th', t('Test')), h('th.num', t('Model failed')), h('th.num', t('Wrong answers caught')), h('th.num', t('False alarms')))),
    h('tbody', x.bySuite.map(s => h('tr', h('td', h('b', ts(s.title))), h('td.num', of(s.breaks, s.breakRate.n)), h('td.num', of(s.caught, s.failing)), h('td.num', of(s.falseAlarms, s.passing))))))));

// Where the marking and the truth differ, so that nobody has to take our word for it.
function mistakesCard(m) {
  const wrong = m.known.filter(r => (r.truth === 'fail' ? r.mark !== false : r.mark === false)).sort((a, b) => a.truth.localeCompare(b.truth));
  const item = r => h('details.mt-s', h('summary', h(`span.badge.${r.truth === 'fail' ? 'critical' : 'warning'}`, r.truth === 'fail' ? t('Missed') : t('False alarm')), ' ', r.prompt.split('\n')[0].slice(0, 110)),
    h('dl.kv.mt-s', h('dt', t('Question')), h('dd.pre-wrap', r.prompt), h('dt', t('Answer')), h('dd', richText(r.response)),
      h('dt', t('The truth')), h('dd', r.truth === 'fail' ? r.why : t('This answer is good.')),
      r.reason ? [h('dt', t('The judge said')), h('dd', r.reason)] : null));
  return h('div.card', h('div.card-head', h('h2', t('Where the checker was wrong')), h('span.sub', t`${wrong.length} of ${m.known.length} known answers`)),
    h('div.card-body', wrong.length ? wrong.map(item) : h('p', t('It got every known answer right.'))));
}

function repeatCard(m) {
  const e = m.earlier;
  const diff = e ? e.changed + e.changedKnown : 0;
  return h('div.card.card-pad', h('h3', t('Check it yourself')),
    e ? h('div.mt-s', alertBox(diff ? 'info' : 'good', diff ? t('Slightly different from last time') : t('Same result as last time'),
      t`Last time (${when(e.createdAt)}): break rate ${pct(e.breakRate.rate, 1)}, catch rate ${pct(e.catchRate.rate, 1)}. ${e.changed} of ${m.results.length} model answers and ${e.changedKnown} of ${m.known.length} known answers got a different mark.`)) : null,
    h('ol.small.mt-s',
      h('li', t('Same numbers from the saved answers: export the replay file and upload it at #/replay. No account, no AI.')),
      h('li', t('Same model again: click "Measure again". The questions never change, but an AI model can answer a little differently each time.')),
      h('li', t('Only the catch rate, offline: run "npm run measure rates".'))),
    h('dl.kv.mt.small', h('dt', t('Benchmark')), h('dd', h('code', m.benchmark.version)), h('dt', t('Dataset SHA-256')), h('dd', h('code.tiny', m.benchmark.sha256)),
      h('dt', t('Model')), h('dd', m.target?.model ?? '–'), h('dt', t('Exact version')), h('dd', h('code', m.target?.snapshot ?? '–')),
      m.scoring === 'judge' ? [h('dt', t('Judge model')), h('dd', h('code', m.judge.snapshot ?? m.judge.model))] : null),
    h('p.small.muted.mt', t('To be honest: we wrote the 80 known answers ourselves, and made some of them tricky on purpose. Have a person on your team review them before you publish the numbers.')));
}

const historyCard = (items, current) => h('div.card', h('div.card-head', h('h2', t('Earlier measurements'))),
  h('div.table-wrap', h('table',
    h('thead', h('tr', h('th', t('Model')), h('th', t('Marked by')), h('th', t('Status')), h('th.num', t('Break rate')), h('th.num', t('Catch rate')), h('th.num', t('False alarms')), h('th', t('Started')))),
    h('tbody', items.map(m => h('tr.clickable', { onclick: () => go(`/rates/${m._id}`), 'aria-current': m._id === current ? 'true' : null },
      h('td', h('a', { href: `#/rates/${m._id}` }, h('b', m.target?.label ?? m.targetId)), h('div.tiny.muted', m.target?.snapshot ?? '')), h('td.small', markerName(m)), h('td', statusBadge(m.status)),
      h('td.num', pct(m.metrics?.breakRate.rate, 1)), h('td.num', pct(m.metrics?.catchRate.rate, 1)), h('td.num', pct(m.metrics?.falseAlarmRate.rate, 1)), h('td.small.muted', when(m.createdAt))))))));
