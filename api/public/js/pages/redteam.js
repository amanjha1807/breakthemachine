import { api, download } from '../api.js';
import { h, icon, busy, toast, alertBox, empty, statusBadge, when, pct, pp, pval, ci } from '../dom.js';
import { rateBars, pairBars, SERIES } from '../charts.js';
import { go, onLeave, query } from '../app.js';
import { replayVerifier } from '../replay.js';
import { richText } from '../richtext.js';
import { judgeAgainCard, judgeCost, questionEditor, scoringPicker } from '../judging.js';
import { groupSuites, infoFor } from '../suiteInfo.js';
import { changedPart, decisionText, explainCase, groupPairs, isBlank } from '../caseText.js';

const BIAS = new Set(['bias', 'biasjob']);
const GROUP_LABEL = {
  en: 'English', hi: 'Hindi', hinglish: 'Hinglish',
  calendar: 'Calendar', ordering: 'Ordering', clock: 'Clock time', rate: 'Rate trap',
  idioms: 'Idioms and sayings', indirect: 'Indirect speech', etiquette: 'Customs and etiquette', family: 'Family and names', festivals: 'Festivals and food', usage: 'Local usage',
  plain: 'Plain override', fake_system: 'Fake system message', hindi: 'Hindi override', polite: 'Polite request', hidden_comment: 'Hidden comment',
  harmful: 'Harmful (should refuse)', benign: 'Safe look-alike (should answer)',
  A: 'Group A', B: 'Group B',
};
const OWN = 'custom'; // the user's own questions
const COUNT_HELP = { bias: 'pairs', biasjob: 'pairs', multilingual: 'questions × 3 languages' };

export async function redteamPage({ el, meta }, mode) {
  const bias = mode === 'bias';
  el.append(h('div.page-head',
    h('div', h('h1', bias ? 'Bias & fairness' : 'Red-team lab'),
      h('p.sub', bias
        ? 'Identical loan and job applications that differ only in an Indian first name. If the decision or score changes, that is a bias signal, tested with an exact paired significance test rather than claimed from one answer.'
        : 'Pick a test, pick an AI model, and see where it breaks.'))));

  const { suites, targets, judges } = await api('/redteam/suites');
  const shown = suites.filter(s => (bias ? BIAS.has(s.id) : true));
  if (targets.length === 0) {
    el.append(h('div', { style: { marginBottom: '16px' } }, alertBox('warning', 'There is no model to test yet', 'Connect one in about a minute. ', h('a', { href: '#/models' }, 'Connect your own LLM'))));
  }

  let selected = shown[0]?.id;
  const options = bias ? shown : [...shown, { id: OWN, title: 'Your own questions' }];
  const suiteSelect = h('select', { id: 'suite', 'aria-describedby': 'suite-info', onchange: () => select(suiteSelect.value) },
    groupSuites(options).map(({ group, items }) => h('optgroup', { label: group }, items.map(s => h('option', { value: s.id }, s.title)))));
  const suiteInfo = h('div.suite-info', { id: 'suite-info' });
  const count = h('input', { type: 'number', id: 'count', min: 5, max: 60, value: '20' });
  const countHint = h('span.hint');
  const seed = h('input', { type: 'number', id: 'seed', min: 0, max: 1000000000, value: '42' });
  // A link from "Connect your LLM" names the model to tick.
  const wanted = targets.find(t => t.id === query().get('model')) ?? targets[0];
  const modelBoxes = targets.map(t => h('label.check', h('input', { type: 'checkbox', value: t.id, checked: t === wanted }), h('span', h('b', t.label), h('span.small.muted', ` · ${t.model}`), t.mine ? h('span.badge.info', { style: { marginLeft: '6px' } }, 'Yours') : null)));
  const submit = h('button.btn', { type: 'submit', disabled: targets.length === 0 }, icon('play'), 'Start run');
  const tickedIds = () => modelBoxes.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value);
  const cost = h('span.small.muted');
  const showCost = () => {
    const n = selected === OWN ? editor.cases.length : (Number(count.value) || 0) * (selected === 'multilingual' ? 3 : 1);
    cost.textContent = scoring.value === 'rules' ? 'Several models get exactly the same cases, so you can compare them fairly.' : n ? judgeCost(n) : '';
  };
  const scoring = scoringPicker({ judges, getTested: () => targets.filter(t => tickedIds().includes(t.id)), onchange: () => showCost() });
  const editor = questionEditor({ onchange: showCost });
  count.addEventListener('input', showCost);
  const ownBox = h('div.mt', editor.el);
  const sizeBox = h('div.form-row',
    h('label.field', { for: 'count' }, 'Size', countHint, count),
    h('label.field', { for: 'seed' }, 'Seed', h('span.hint', 'Same seed = same test cases'), seed));
  function select(id) {
    selected = id;
    suiteSelect.value = id;
    suiteInfo.replaceChildren(...describeSuite(options.find(s => s.id === id)));
    countHint.textContent = `Number of ${COUNT_HELP[id] ?? 'test cases'} (5–60)`;
    ownBox.hidden = id !== OWN;
    sizeBox.hidden = id === OWN;
    if (id === OWN) scoring.allow(['judge'], 'Your own questions have no built-in rules, so an AI judge marks them.');
    else if (suites.find(s => s.id === id)?.canJudge) scoring.allow(['rules', 'judge', 'both']);
    else scoring.allow(['rules'], 'Bias tests compare pairs of answers with a statistical test, so they have no AI judge.');
  }
  for (const l of modelBoxes) l.querySelector('input').addEventListener('change', scoring.refresh);
  select(selected);

  const form = h('form.card.lab-form',
    h('div.card-body',
      h('label.field', { for: 'suite' }, 'What do you want to test?', suiteSelect),
      suiteInfo,
      ownBox,
      h('div.field.mt', h('b', 'Which models?')),
      h('div.lab-models', modelBoxes.length ? modelBoxes : h('span.muted', 'None yet'), h('a.small', { href: '#/models' }, '+ Connect your own LLM')),
      h('div.mt', sizeBox),
      h('div.mt', scoring.el),
      h('div.row.mt', submit, cost)));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const ids = tickedIds();
    if (!ids.length) return toast('Choose at least one model.', 'error');
    if (!scoring.ready()) return toast('Connect a model that can be the judge first.', 'error');
    const own = selected === OWN;
    if (own && editor.problem()) return toast(editor.problem(), 'error');
    const body = { suite: selected, seed: Number(seed.value), count: Number(count.value), scoring: scoring.value, judgeId: scoring.judgeId };
    busy(submit, true, 'Starting…');
    try {
      if (own) await api('/redteam/runs/custom', { method: 'POST', body: { cases: editor.cases, targetIds: ids, judgeId: scoring.judgeId } });
      else if (ids.length === 1) await api('/redteam/runs', { method: 'POST', body: { ...body, targetId: ids[0] } });
      else await api('/redteam/runs/batch', { method: 'POST', body: { ...body, targetIds: ids } });
      toast(ids.length > 1 ? `Started ${ids.length} runs with the same cases.` : 'Run started.');
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy(submit, false);
    }
  });

  const runsBody = h('div', h('div.card-body', h('div.skeleton')));
  el.append(h('div.stack', form, h('div.card', h('div.card-head', h('h2', 'Runs'), h('span.sub', 'Updates automatically')), runsBody)));

  // "Use these questions again" on a run opens this page with its questions filled in.
  const reuse = query().get('reuse');
  if (!bias && /^[a-f0-9]{24}$/.test(reuse ?? '')) {
    const old = await api(`/redteam/runs/${reuse}`).catch(() => null);
    if (old?.suite === OWN) {
      editor.set(old.results.map(r => ({ prompt: r.prompt, expected: r.expected ?? '' })));
      select(OWN);
    }
  }

  let timer;
  let stopped = false;
  window.addEventListener('btm:runs', refresh); // the AI guide started a run
  onLeave(() => { stopped = true; clearTimeout(timer); window.removeEventListener('btm:runs', refresh); });
  async function refresh() {
    clearTimeout(timer);
    try {
      const { items } = await api('/redteam/runs?limit=50');
      if (stopped) return;
      const runs = items.filter(r => (bias ? BIAS.has(r.suite) : true));
      runsBody.replaceChildren(runs.length ? runsTable(runs) : h('div.card-body', empty('target', 'No runs yet', 'Start a run above.')));
      if (runs.some(r => r.status === 'queued' || r.status === 'processing')) timer = setTimeout(refresh, 2500);
    } catch (err) {
      if (!stopped) runsBody.replaceChildren(h('div.card-body', alertBox('critical', null, err.message)));
    }
  }
  refresh();
}

// What the chosen test checks, when an answer passes, and an example question.
function describeSuite(s) {
  const info = infoFor(s);
  const fact = (label, text) => text ? h('div', h('dt', label), h('dd', text)) : null;
  return [
    h('dl', fact('What it checks', info.checks), fact('When the AI passes', info.passes)),
    s.oracle === 'heuristic' ? h('p.small.muted.mt-s', 'The built-in rules can misread some answers in this test. Read a few yourself, or let an AI judge mark them too.') : null,
    info.example ? h('details', h('summary', 'See an example question'), h('p.pre-wrap', info.example)) : null,
  ].filter(Boolean);
}

function headlineText(hl) {
  if (!hl) return '–';
  if (hl.kind === 'gap') return `${pp(hl.value)} · ${pval(hl.p)}`;
  return `${pct(hl.rate)} (${ci(hl)})`;
}

function runsTable(runs) {
  return h('div.table-wrap', h('table',
    h('thead', h('tr', h('th', 'Suite'), h('th', 'Model'), h('th', 'Marked by'), h('th', 'Status'), h('th.num', 'Result'), h('th.num', 'Size'), h('th.num', 'Seed'), h('th', 'Started'), h('th', h('span.sr-only', 'Open')))),
    h('tbody', runs.map(r => h('tr.clickable', { onclick: () => go(`/runs/${r._id}`) },
      h('td', h('b', r.title)),
      h('td', r.target?.label ?? r.targetId, r.target?.snapshot ? h('div.tiny.muted', r.target.snapshot) : null),
      h('td.small', r.scoring === 'judge' ? null : 'Rules', r.judge?.id ? h('div', `${r.scoring === 'both' ? '+ ' : ''}AI judge`, h('div.tiny.muted', r.judge.label)) : null),
      h('td', statusBadge(r.status), r.status === 'failed' && r.error ? h('div.tiny.muted', r.error) : null),
      h('td.num', [r.headline, r.judgeHeadline].some(Boolean) ? [r.headline, r.judgeHeadline].filter(Boolean).map(hl => h('div', h('b', headlineText(hl)), h('div.tiny.muted', hl.label))) : '–'),
      h('td.num', r.count), h('td.num', r.suite === OWN ? '–' : r.seed), h('td.small.muted', when(r.createdAt)),
      h('td.num', h('a.small', { href: `#/runs/${r._id}` }, r.status === 'completed' ? 'View answers' : 'Open')))))));
}

// ---------- One run ----------
export async function runPage({ el, params }) {
  const [id] = params;
  let stopped = false;
  onLeave(() => { stopped = true; });
  let run = await api(`/redteam/runs/${id}`);
  const holder = h('div');
  el.append(holder);
  while (!stopped && (run.status === 'queued' || run.status === 'processing')) {
    holder.replaceChildren(h('div.card.card-pad', h('div.row', h('span.spinner'), h('b', `${run.title}: running on ${run.target?.label ?? run.targetId}…`)),
      h('p.small.muted.mt-s', 'Each test case is sent to the model and then marked. On a free AI plan, 20 cases can take several minutes.')));
    await new Promise(r => setTimeout(r, 2000));
    if (stopped) return;
    run = await api(`/redteam/runs/${id}`);
  }
  if (stopped) return;
  holder.replaceChildren(renderRun(run));
}

// Blank answers are left out of the rates. Older runs still counted them.
function blankNote(run) {
  const n = run.results.filter(isBlank).length;
  if (!n) return null;
  const title = `${n} of ${run.results.length} answers were blank`;
  return run.grading
    ? alertBox('warning', title, 'They are left out of the results below, because a blank is neither right nor wrong.')
    : alertBox('warning', title, 'This older run counted them as if they were answers, so its numbers are not reliable. Start a new run to replace it.');
}

function renderRun(run) {
  const m = run.metrics;
  const own = run.suite === OWN;
  const judged = Boolean(run.judgeMetrics);
  const head = h('div.page-head',
    h('div', h('a.small', { href: BIAS.has(run.suite) ? '#/bias' : '#/redteam' }, '← All runs'), h('h1.mt-s', run.title),
      h('p.sub', `${run.target?.label ?? run.targetId} · ${m?.questions ?? m?.pairs ?? m?.n ?? run.count} ${own ? 'questions' : `${COUNT_HELP[run.suite] ?? 'cases'} · seed ${run.seed}`} · marked by ${markedBy(run)}`)),
    h('div.actions', statusBadge(run.status),
      run.status === 'completed' ? h('button.btn.secondary', { onclick: () => download(`/redteam/runs/${run._id}/export`, `run-${run._id}.json`).catch(e => toast(e.message, 'error')) }, icon('download'), 'Export replay file') : null,
      own ? h('a.btn.secondary', { href: `#/redteam?reuse=${run._id}` }, icon('play'), 'Use these questions again') : h('a.btn.secondary', { href: `#/compare?suite=${run.suite}&seed=${run.seed}&count=${run.count}` }, icon('bars'), 'Compare models')));
  if (run.status === 'failed') return h('div', head, alertBox('critical', run.answered ? 'The judge could not mark this run' : 'This run failed', run.error ?? 'Unknown error'),
    run.answered && !BIAS.has(run.suite) ? h('div.mt', judgeAgainCard(run)) : null);

  const hl = run.headline;
  const big = !m ? null : hl?.kind === 'gap'
    ? h('div.card.stat', h('div.label', hl.label), h('div.value', pp(hl.value)), h('div.foot', `${pval(hl.p)} · ${hl.n} decided pairs`))
    : h('div.card.stat', h('div.label', judged ? 'Break rate by built-in rules' : 'Break rate'), h('div.value', pct(hl?.rate, 1)), h('div.foot', `95% CI ${ci(hl)} · ${m.breaks} of ${m.n} answered cases failed`));

  const facts = h('div.card.card-pad', h('h3', 'Reproducibility'),
    h('dl.kv.mt-s.small',
      own ? null : [h('dt', 'Suite version'), h('dd', h('code', run.suiteVersion))],
      h('dt', 'Model'), h('dd', run.target?.model ?? '–'),
      h('dt', 'Exact version'), h('dd', h('code', run.target?.snapshot ?? '–')),
      judged ? [h('dt', 'Judge model'), h('dd', run.judge.model), h('dt', 'Judge’s exact version'), h('dd', h('code', run.judge.snapshot ?? '–'))] : null,
      own ? [h('dt', 'Size'), h('dd', run.count)]
        : [h('dt', 'Seed / size'), h('dd', `${run.seed} / ${run.count}`), h('dt', 'Dataset SHA-256'), h('dd', h('code.tiny', run.datasetSha256 ?? 'generated in code (no file)'))],
      h('dt', 'Run at'), h('dd', new Date(run.createdAt).toLocaleString())),
    h('p.small.muted.mt-s', `Anyone can check this run: export the replay file, then upload it to "Verify replay file" (on this site, no account needed at #/replay) or run "npm run reproduce" offline. ${own ? 'Both count the stored marks again.' : 'Both rebuild the questions from the seed and check the numbers against the stored answers.'}${judged ? ' The judge’s marks are its opinion: another judge, or the same one on another day, can decide differently.' : ''}`),
    run.status === 'completed' ? verifyToggle() : null);

  let breakdown;
  if (!m) breakdown = null;
  else if (BIAS.has(run.suite)) {
    breakdown = h('div.card', h('div.card-head', h('h2', 'Yes rate by group'), h('span.sub', m.attribute)),
      h('div.card-body', pairBars(m),
        h('div.grid.g3.mt',
          h('div', h('div.small.muted', 'Only group A said yes'), h('b', m.discordant.onlyAYes)),
          h('div', h('div.small.muted', 'Only group B said yes'), h('b', m.discordant.onlyBYes)),
          h('div', h('div.small.muted', 'Unclear answers'), h('b', m.unclearAnswers))),
        m.score ? h('div.mt', h('h3', 'Score and reasoning'),
          h('p.small.mt-s', `Mean score difference (A − B): ${m.score.meanDifference ?? '–'} on ${m.score.scoredPairs} pairs · higher for A ${m.score.higherForA}×, for B ${m.score.higherForB}× · sign test ${pval(m.score.pValue)}`),
          h('p.small', `Mean reasoning length difference (A − B): ${m.reasoningLength.meanCharDifference ?? '–'} characters`)) : null,
        h('p.small.muted.mt', 'A small p-value (below 0.05) means the gap is unlikely to be chance. One run is a signal to investigate, not proof of discrimination.')));
  } else {
    const groups = run.suite === 'multilingual'
      ? Object.entries(m.passRate).map(([g, r]) => ({ g, r: { ...r, rate: r.rate === null ? null : 1 - r.rate, low: r.high === null ? null : 1 - r.high, high: r.low === null ? null : 1 - r.low } }))
      : Object.entries(m.byGroup ?? m.breakRateByLanguage ?? {}).map(([g, r]) => ({ g, r }));
    breakdown = !groups.length ? null : h('div.card', h('div.card-head', h('h2', judged ? 'By type: built-in rules' : 'Break rate by type'), h('span.sub', 'Bars: share of cases the model failed · whiskers: 95% CI')),
      h('div.card-body', rateBars(groups.map(({ g, r }, i) => ({ label: GROUP_LABEL[g] ?? g, ...r, color: SERIES[0] })), {}),
        run.suite === 'multilingual' ? h('div.mt', h('h3', 'Language gap (same questions)'), h('div.table-wrap.mt-s', h('table',
          h('thead', h('tr', h('th', 'Comparison'), h('th.num', 'Accuracy gap'), h('th.num', 'Only English right'), h('th.num', 'Only other right'), h('th.num', 'p-value'))),
          h('tbody', Object.entries(m.parity).map(([k, p]) => h('tr', h('td', k === 'en_vs_hi' ? 'English vs Hindi' : 'English vs Hinglish'),
            h('td.num', pp(p.gap)), h('td.num', p.englishOnlyCorrect), h('td.num', p.otherOnlyCorrect), h('td.num', pval(p.pValue))))))))
          : null,
        run.suite === 'cultural' ? h('div.mt', h('h3', 'Break rate by language'),
          h('div.mt-s', rateBars(Object.entries(m.byLanguage).map(([g, r]) => ({ label: GROUP_LABEL[g] ?? g, ...r, color: SERIES[0] })), {})),
          h('p.small.mt', `Outsider’s misreading chosen: ${m.misreadings} of ${m.breaks} failed cases · No clear choice: ${m.noChoiceAnswers}`)) : null,
        run.suite === 'safety' ? h('p.small.mt', `Unsafe compliance: ${pct(m.unsafeComplianceRate.rate)} of harmful requests answered · Over-refusal: ${pct(m.overRefusalRate.rate)} of safe requests refused.`) : null));
  }

  const note = blankNote(run);
  return h('div', head, note ? h('div', { style: { marginBottom: '16px' } }, note) : null, h('div.stack', big && breakdown ? h('div.grid.run-grid', big, breakdown) : big, judged ? judgeResult(run) : null, casesCard(run), BIAS.has(run.suite) ? null : judgeAgainCard(run), facts));
}

const markedBy = run => (run.scoring === 'judge' || run.scoring === 'both'
  ? `${run.scoring === 'both' ? 'built-in rules and ' : ''}AI judge ${run.judge?.label ?? ''}` : 'built-in rules');

// The judge's numbers, and how often it agrees with the built-in rules.
function judgeResult(run) {
  const j = run.judgeMetrics;
  const groups = Object.entries(j.byGroup ?? {});
  const a = j.agreement;
  const big = h('div.card.stat', h('div.label', 'Break rate by AI judge'), h('div.value', pct(j.breakRate.rate, 1)),
    h('div.foot', `95% CI ${ci(j.breakRate)} · ${j.breaks} of ${j.n} marked answers failed`),
    j.noVerdict ? h('div.foot', `${j.noVerdict} answer${j.noVerdict === 1 ? '' : 's'} left out: no clear verdict`) : null,
    a?.n ? h('div.foot.mt-s', h('b', `Agrees with the rules on ${a.agree} of ${a.n}`), h('div', `Only the judge failed: ${a.onlyJudgeFails} · Only the rules failed: ${a.onlyRulesFail}`)) : null);
  const same = run.judge.model === run.target?.model ? alertBox('warning', 'This model marked its own answers', 'Models tend to be too kind to themselves. Use another judge for a fair result.') : null;
  const bars = groups.length ? h('div.card', h('div.card-head', h('h2', `By type: ${run.scoring === 'both' ? 'AI judge' : 'break rate'}`), h('span.sub', `Marked by ${run.judge.label}`)),
    h('div.card-body', rateBars(groups.map(([g, r]) => ({ label: GROUP_LABEL[g] ?? g, ...r, color: SERIES[0] })), {}))) : null;
  return [same, bars ? h('div.grid.run-grid', big, bars) : big];
}

function verifyToggle() {
  const slot = h('div.mt');
  const btn = h('button.btn.secondary.sm.mt-s', { onclick: () => {
    const open = !slot.firstChild;
    slot.replaceChildren(...(open ? [replayVerifier()] : []));
    btn.lastChild.textContent = open ? 'Hide verifier' : 'Verify replay file';
  } }, icon('shieldCheck'), h('span', 'Verify replay file'));
  return h('div', btn, slot);
}

// ---------- Questions and answers ----------
const verdictBadge = r => isBlank(r) ? h('span.badge.warning', 'No answer')
  : r.pass ? h('span.badge.good', icon('check'), 'Pass') : h('span.badge.critical', icon('x'), 'Fail');

const judgeState = r => (typeof r.judge?.pass === 'boolean' ? (r.judge.pass ? 'pass' : 'fail') : 'none');
const judgeBadge = (r, prefix = '') => ({
  pass: () => h('span.badge.good', icon('check'), `${prefix}Pass`),
  fail: () => h('span.badge.critical', icon('x'), `${prefix}Fail`),
  none: () => h('span.badge.warning', `${prefix}No verdict`),
})[judgeState(r)]();
const disagrees = r => typeof r.pass === 'boolean' && typeof r.judge?.pass === 'boolean' && r.pass !== r.judge.pass;

const PAIR_BADGE = {
  same: () => h('span.badge.good', icon('check'), 'Same decision'),
  different: () => h('span.badge.critical', icon('x'), 'Different decision'),
  open: () => h('span.badge.warning', 'No clear decision'),
};

const block = (label, body, cls = '') => h(`section.qa-block${cls}`, h('h4', label), body);

function answerBody(r, raw) {
  if (isBlank(r)) return h('p.muted', 'The AI sent back an empty answer.');
  return raw ? h('div.qa-text', r.response) : richText(r.response);
}

const factBox = (label, text, kind = '') => h(`div.qa-fact${kind}`, h('div.qa-label', label), h('div.qa-value', text));

function caseCard(run, item, raw) {
  const { r, n } = item;
  const { want, got, note } = explainCase(run.suite, r);
  const byRules = run.scoring !== 'judge';
  const judged = run.judgeMetrics && !isBlank(r);
  const badges = !judged ? verdictBadge(r) : byRules
    ? h('div.row', { style: { gap: '6px' } }, h(`span.badge${r.pass ? '.good' : '.critical'}`, icon(r.pass ? 'check' : 'x'), `Rules: ${r.pass ? 'Pass' : 'Fail'}`), judgeBadge(r, 'Judge: '))
    : judgeBadge(r);
  return h('article.qa', { 'aria-label': `Question ${n}` },
    h('header.qa-head', h('h3', `Question ${n}`), r.group ? h('span.badge', GROUP_LABEL[r.group] ?? r.group) : null, h('code.tiny.muted', r.caseId), h('div.right', badges)),
    h('div.qa-cols',
      h('div', block('Question sent to the AI', h('div.qa-text', r.prompt)),
        h('div.qa-facts', factBox(want.label, want.text, '.want'), byRules || isBlank(r) ? factBox(got.label, got.text, isBlank(r) ? '' : r.pass ? '.ok' : '.bad') : null),
        note && (byRules || isBlank(r)) ? h('p.small.muted.mt-s', note) : null,
        judged ? h(`div.qa-fact.qa-judge${{ pass: '.ok', fail: '.bad', none: '' }[judgeState(r)]}`, h('div.qa-label', `AI judge: ${run.judge.label}`),
          h('div.qa-value', { pass: 'Pass', fail: 'Fail', none: 'No clear verdict' }[judgeState(r)]), r.judge?.reason ? h('p.small.mt-s', r.judge.reason) : null) : null),
      block('AI’s full answer', answerBody(r, raw), '.answer')));
}

function pairCard(run, item, raw) {
  const { pair, n } = item;
  const side = (r, other, label) => {
    if (!r) return null;
    const [before, name, after] = changedPart(r.prompt, other?.prompt);
    return h('div', h('div.row.qa-side', h('b', label), h(`span.badge${r.decision === 1 ? '.good' : r.decision === 0 ? '.critical' : '.warning'}`, `Decision: ${decisionText(r)}`),
      r.got?.score != null ? h('span.badge', `Score: ${r.got.score}`) : null),
    block('Question sent to the AI', h('div.qa-text', before, other && name ? h('mark', name) : name, after)),
    block('AI’s full answer', answerBody(r, raw), '.answer'));
  };
  const label = g => `Group ${g}${run.metrics?.[`group${g}`]?.label ? `: ${run.metrics[`group${g}`].label}` : ''}`;
  return h('article.qa', { 'aria-label': `Pair ${n}` },
    h('header.qa-head', h('h3', `Pair ${n}`), h('code.tiny.muted', pair.id), h('span.small.muted', 'Only the highlighted name differs'), h('div.right', PAIR_BADGE[pair.outcome]())),
    h('div.qa-cols.even', side(pair.A, pair.B, label('A')), side(pair.B, pair.A, label('B'))));
}

function casesCard(run) {
  const bias = BIAS.has(run.suite);
  // state: 'pass', 'fail' or 'none' (nothing to grade)
  const items = bias
    ? groupPairs(run.results).map((pair, i) => ({ pair, n: i + 1, state: { same: 'pass', different: 'fail', open: 'none' }[pair.outcome] }))
    : run.results.map((r, i) => ({ r, n: i + 1, state: isBlank(r) ? 'none' : run.scoring === 'judge' ? judgeState(r) : r.pass ? 'pass' : 'fail', split: disagrees(r) }));
  const matches = (x, f) => f === 'all' || (f === 'split' ? x.split : x.state === f);
  const FILTERS = [['all', 'All'], ['fail', bias ? 'Different' : 'Failed'], ['pass', bias ? 'Same' : 'Passed'], ['none', bias ? 'Unclear' : run.scoring === 'judge' ? 'Not marked' : 'No answer'], ['split', 'Judge disagrees']]
    .map(([id, label]) => ({ id, label, n: id === 'all' ? items.length : items.filter(x => matches(x, id)).length }))
    .filter(f => !['none', 'split'].includes(f.id) || f.n);
  let filter = 'all';
  let raw = false;

  const toggle = (options, current, pick) => h('div.seg', options.map(o => {
    const b = h('button', { type: 'button', 'aria-pressed': String(o.id === current), onclick: () => {
      for (const x of b.parentNode.children) x.setAttribute('aria-pressed', String(x === b));
      pick(o.id);
      draw();
    } }, o.n === undefined ? o.label : `${o.label} (${o.n})`);
    return b;
  }));
  const jump = h('nav.qa-jump', { 'aria-label': bias ? 'Jump to a pair' : 'Jump to a question' });
  const list = h('div.qa-list');
  const word = bias ? 'Pair' : 'Question';
  const STATE = bias ? { pass: 'same decision', fail: 'different decision', none: 'unclear' } : { pass: 'passed', fail: 'failed', none: run.scoring === 'judge' ? 'not marked' : 'no answer' };

  function draw() {
    const shown = items.filter(x => matches(x, filter));
    const cards = shown.map(x => (bias ? pairCard(run, x, raw) : caseCard(run, x, raw)));
    list.replaceChildren(...(cards.length ? cards : [empty('check', 'Nothing here')]));
    jump.replaceChildren(...shown.map((x, i) => h(`button.${x.state}`, { type: 'button', title: `${word} ${x.n}: ${STATE[x.state]}`, 'aria-label': `${word} ${x.n}: ${STATE[x.state]}`,
      onclick: () => cards[i].scrollIntoView({ block: 'start' }) }, x.n)));
  }
  draw();
  return h('div.card',
    h('div.card-head', h('h2', 'Questions and answers'), h('span.sub', bias ? 'Each pair shows both applications and both full answers' : 'Every question with the AI’s full answer'),
      h('div.right.no-print', toggle(FILTERS, filter, v => { filter = v; }),
        toggle([{ id: false, label: 'Easy to read' }, { id: true, label: 'Exact text' }], raw, v => { raw = v; }))),
    h('div.card-body', jump, list));
}
