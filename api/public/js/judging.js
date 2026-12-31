import { t, ts } from './i18n.js';
import { api } from './api.js';
import { h, icon, busy, toast, alertBox } from './dom.js';
import { go } from './app.js';

// Everything on the page about "LLM as a judge": who marks the answers, which
// model is the judge, and the editor for the user's own questions.

export const SCORING = {
  rules: { name: t('Built-in rules'), text: t('Our code compares each answer with the answer key. Free, instant, and the same every time.') },
  judge: { name: t('AI judge'), text: t('A model you trust reads every answer, passes or fails it, and tells you why.') },
  both: { name: t('Both'), text: t('See both results together, and every answer they disagree on.') },
};
const JUDGE_BATCH = 5; // answers per request, as in redteam/judge.js

export function judgeSelect(judges, chosen) {
  const select = h('select', { id: 'judge' }, judges.map(j => h('option', { value: j.id }, `${ts(j.label)}${j.mine ? t(' · yours') : ''}`)));
  if (judges.some(j => j.id === chosen)) select.value = chosen;
  return select;
}

// The three choices and the judge picker. getTested() returns the models that are
// ticked, to warn when a model would mark its own answers.
export function scoringPicker({ judges, getTested, onchange }) {
  let value = 'rules';
  let allowed = ['rules', 'judge', 'both'];
  let touched = false; // the user picked the judge, so do not change it for them
  const how = h('select', { id: 'scoring', onchange: () => { value = how.value; draw(); } },
    Object.entries(SCORING).map(([id, s]) => h('option', { value: id }, s.name)));
  const select = judgeSelect(judges);
  select.addEventListener('change', () => { touched = true; draw(); });
  const note = h('div');
  const noJudge = alertBox('warning', t('You don\'t have a model that can be the judge yet'), h('a', { href: '#/models' }, t('Connect an LLM you trust')), t(', then come back here.'));
  const picker = h('div.mt', judges.length
    ? [h('label.field', { for: 'judge' }, t('Judge model'), h('span.hint', t('Pick a stronger model than the one you\'re testing, ideally from another company.')), select),
      h('p.small.mt-s', t('Don\'t see your judge here? '), h('a', { href: '#/models' }, t('Connect it')), t(', just like any other model.'))]
    : noJudge);
  const about = h('p.small.muted.mt-s');
  let why = '';
  const el = h('div', h('label.field', { for: 'scoring' }, t('Who marks the answers?'), how), about, picker, note);

  const sameModel = (a, b) => a && b && (a.id === b.id || a.model === b.model);
  const chosen = () => judges.find(j => j.id === select.value);
  function draw() {
    const tested = getTested();
    if (!touched) {
      const other = judges.find(j => !tested.some(t => sameModel(t, j)));
      if (other) select.value = other.id;
    }
    how.value = value;
    how.disabled = allowed.length === 1;
    about.textContent = why || SCORING[value].text;
    picker.hidden = value === 'rules';
    const own = value !== 'rules' && tested.find(t => sameModel(t, chosen()));
    note.replaceChildren(...(own ? [h('div.mt-s', alertBox('warning', t('This model would be marking itself'), t`Models tend to be too kind to themselves. Choose a judge other than "${own.label}" if you can.`))] : []));
    onchange?.(value);
  }
  return {
    el,
    refresh: draw,
    // Limits the choices for the selected questions, and says why.
    allow(ids, because = '') {
      allowed = ids;
      if (!ids.includes(value)) value = ids[0];
      why = because;
      draw();
    },
    get value() { return value; },
    get judgeId() { return value === 'rules' ? undefined : select.value || undefined; },
    ready: () => value === 'rules' || judges.length > 0,
  };
}

// known: it also marks known answers for the catch rate, two for each of the first 20 questions.
export const judgeCost = (n, known) => {
  const calls = Math.ceil(n / JUDGE_BATCH) + (known ? Math.ceil((2 * Math.min(n, 20)) / JUDGE_BATCH) : 0);
  if (known) return t`The judge uses about ${calls} extra requests per tested model: some to mark the answers, the rest to measure its catch rate.`;
  return t`The judge marks up to ${JUDGE_BATCH} answers per request, so ${n} answer${n === 1 ? ' uses' : 's use'} about ${calls} extra request${calls === 1 ? '' : 's'} per tested model.`;
};

// ---------- The user's own questions ----------
export const MAX_OWN = 40;

// "Question | good answer", one per line. A tab works too, for cells copied from a spreadsheet.
export function parseLines(text) {
  return String(text ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const at = l.search(/[|\t]/);
    return at < 0 ? { prompt: l, expected: '' } : { prompt: l.slice(0, at).trim(), expected: l.slice(at + 1).trim() };
  }).filter(c => c.prompt);
}

export function questionEditor({ onchange } = {}) {
  let rows = [];
  const list = h('div.stack');
  const count = h('span.small.muted');
  const add = h('button.btn.secondary.sm', { type: 'button', onclick: () => { addRow().q.focus(); } }, t('Add a question'));
  const box = h('textarea', { id: 'own-paste', rows: 5, placeholder: t('What is the capital of Australia? | Canberra\nExplain why the sky is blue to a child') });
  const paste = h('details.small', h('summary', t('Paste many questions at once')),
    h('label.field.mt-s', { for: 'own-paste' }, t('One question per line'), h('span.hint', t('Want to add the good answer? Put | after the question. You can also paste two columns from a spreadsheet.')), box),
    h('button.btn.secondary.sm.mt-s', { type: 'button', onclick: () => {
      const cases = parseLines(box.value);
      if (!cases.length) return toast(t('Paste at least one question first.'), 'error');
      const room = MAX_OWN - filled().length;
      set([...filled(), ...cases.slice(0, room)]);
      box.value = '';
      if (cases.length > room) toast(t`Added ${room}. A run can have up to ${MAX_OWN} questions.`, 'error');
    } }, t('Add these questions')));

  function update() {
    rows.forEach((r, i) => { r.title.textContent = t`Question ${i + 1}`; r.remove.hidden = rows.length === 1; });
    add.disabled = rows.length >= MAX_OWN;
    count.textContent = t`${filled().length} of up to ${MAX_OWN}`;
    onchange?.();
  }
  function addRow({ prompt = '', expected = '' } = {}) {
    const q = h('textarea', { rows: 2, maxlength: 4000, 'aria-label': t('Question'), placeholder: t('Write the question just as you\'d ask the AI'), value: prompt, oninput: update });
    const a = h('textarea', { rows: 2, maxlength: 2000, 'aria-label': t('Good answer (optional)'), placeholder: t('The right answer, or what it must mention'), value: expected });
    const row = { q, a, title: h('b.small'), remove: h('button.btn.ghost.sm', { type: 'button', onclick: () => { rows = rows.filter(r => r !== row); row.el.remove(); update(); } }, t('Remove')) };
    row.el = h('div.own-row', h('div.row', { style: { justifyContent: 'space-between' } }, row.title, row.remove),
      h('div.grid.g2', h('label.field', t('Question'), q), h('label.field', t('Good answer (optional)'), a)));
    rows.push(row);
    list.append(row.el);
    update();
    return row;
  }
  const filled = () => rows.map(r => ({ prompt: r.q.value.trim(), expected: r.a.value.trim() })).filter(c => c.prompt);
  function set(cases) {
    rows = [];
    list.replaceChildren();
    for (const c of cases.length ? cases : [{}]) addRow(c);
  }
  set([]);
  return {
    el: h('div.stack', h('div.row', h('b', t('Your questions')), count), list, h('div.row', add), paste,
      h('p.small.muted', t('If you leave this empty, the judge goes by its own knowledge, and that can be wrong.'))),
    set,
    // Question shorter than 3 characters, or a good answer without its question.
    problem: () => (!filled().length ? t('Write at least one question.')
      : rows.some(r => !r.q.value.trim() && r.a.value.trim()) ? t('You wrote a good answer without a question.')
        : filled().some(c => c.prompt.length < 3) ? t('A question needs at least 3 characters.') : null),
    get cases() { return filled(); },
  };
}

// ---------- On a finished run ----------
// Marks the stored answers with another judge, without asking the tested model again.
export function judgeAgainCard(run) {
  const slot = h('div.card-body', h('div.skeleton'));
  api('/redteam/suites').then(({ judges }) => {
    if (!judges.length) return slot.replaceChildren(alertBox('info', null, t('Connect an LLM you trust first. '), h('a', { href: '#/models' }, t('Connect your LLM'))));
    const other = judges.find(j => j.id !== run.judge?.id && j.model !== run.target?.model);
    const select = judgeSelect(judges, other?.id);
    const btn = h('button.btn', { type: 'button', onclick: async () => {
      busy(btn, true, t('Starting…'));
      try {
        const { id } = await api(`/redteam/runs/${run._id}/judge`, { method: 'POST', body: { judgeId: select.value, scoring: run.scoring === 'judge' ? 'judge' : 'both' } });
        go(`/runs/${id}`);
      } catch (err) {
        toast(err.message, 'error');
        busy(btn, false);
      }
    } }, icon('scale'), t('Mark with this judge'));
    slot.replaceChildren(h('div.form-row', h('label.field', { for: 'judge' }, t('Judge model'), select), h('div', { style: { alignSelf: 'end' } }, btn)),
      h('p.small.muted.mt-s', t`The stored answers are used, so ${run.target?.label ?? t('the tested model')} is not asked again. The result is saved as a new run.`));
  }).catch(err => slot.replaceChildren(alertBox('critical', null, err.message)));
  return h('div.card.no-print', h('div.card-head', h('h2', run.judgeMetrics ? t('Ask another judge') : t('Mark these answers with an AI judge'))), slot);
}
