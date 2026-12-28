import { api } from './api.js';
import { h, icon, busy, toast, alertBox } from './dom.js';
import { go } from './app.js';

// Everything on the page about "LLM as a judge": who marks the answers, which
// model is the judge, and the editor for the user's own questions.

export const SCORING = {
  rules: { name: 'Built-in rules', text: 'Our code checks each answer against our answer key. Free, instant, and always the same.' },
  judge: { name: 'AI judge', text: 'A model you trust reads each answer and marks it pass or fail, with a reason.' },
  both: { name: 'Both', text: 'See the two results side by side, and every answer where they disagree.' },
};
const JUDGE_BATCH = 5; // answers per request, as in redteam/judge.js

export function judgeSelect(judges, chosen) {
  const select = h('select', { id: 'judge' }, judges.map(j => h('option', { value: j.id }, `${j.label}${j.mine ? ' · yours' : ''}`)));
  if (judges.some(j => j.id === chosen)) select.value = chosen;
  return select;
}

// The three choices and the judge picker. getTested() returns the models that are
// ticked, to warn when a model would mark its own answers.
export function scoringPicker({ judges, getTested, onchange }) {
  let value = 'rules';
  let allowed = ['rules', 'judge', 'both'];
  let touched = false; // the user picked the judge, so do not change it for them
  const cards = Object.entries(SCORING).map(([id, s]) => {
    const b = h('button.suite-card', { type: 'button', onclick: () => { value = id; draw(); } }, h('h3', s.name), h('p', s.text));
    b.dataset.id = id;
    return b;
  });
  const select = judgeSelect(judges);
  select.addEventListener('change', () => { touched = true; draw(); });
  const note = h('div');
  const noJudge = alertBox('warning', 'There is no model that can be the judge yet', h('a', { href: '#/models' }, 'Connect the LLM you trust'), ', then come back here.');
  const picker = h('div.mt', judges.length
    ? [h('label.field', { for: 'judge' }, 'Judge model', h('span.hint', 'Use a stronger model than the one you test, ideally from another company.'), select),
      h('p.small.mt-s', 'Your judge is not in the list? ', h('a', { href: '#/models' }, 'Connect it'), ' the same way as a model to test.')]
    : noJudge);
  const reason = h('p.small.muted.mt-s');
  const el = h('div', h('div.field', h('b', 'Who marks the answers?')), h('div.grid.g3.mt-s', cards), reason, picker, note);

  const sameModel = (a, b) => a && b && (a.id === b.id || a.model === b.model);
  const chosen = () => judges.find(j => j.id === select.value);
  function draw() {
    const tested = getTested();
    if (!touched) {
      const other = judges.find(j => !tested.some(t => sameModel(t, j)));
      if (other) select.value = other.id;
    }
    for (const c of cards) {
      c.setAttribute('aria-pressed', String(c.dataset.id === value));
      c.disabled = !allowed.includes(c.dataset.id);
    }
    picker.hidden = value === 'rules';
    const own = value !== 'rules' && tested.find(t => sameModel(t, chosen()));
    note.replaceChildren(...(own ? [h('div.mt-s', alertBox('warning', 'This model would mark its own answers', `Models tend to be too kind to themselves. Choose a judge other than "${own.label}" if you can.`))] : []));
    onchange?.(value);
  }
  return {
    el,
    refresh: draw,
    // Limits the choices for the selected questions, and says why.
    allow(ids, why = '') {
      allowed = ids;
      if (!ids.includes(value)) value = ids[0];
      reason.textContent = why;
      draw();
    },
    get value() { return value; },
    get judgeId() { return value === 'rules' ? undefined : select.value || undefined; },
    ready: () => value === 'rules' || judges.length > 0,
  };
}

export const judgeCost = n => {
  const calls = Math.ceil(n / JUDGE_BATCH);
  return `The judge marks up to ${JUDGE_BATCH} answers per request, so ${n} answer${n === 1 ? ' uses' : 's use'} about ${calls} extra request${calls === 1 ? '' : 's'} per tested model.`;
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
  const add = h('button.btn.secondary.sm', { type: 'button', onclick: () => { addRow().q.focus(); } }, 'Add a question');
  const box = h('textarea', { id: 'own-paste', rows: 5, placeholder: 'What is the capital of Australia? | Canberra\nExplain why the sky is blue to a child' });
  const paste = h('details.small', h('summary', 'Paste many questions at once'),
    h('label.field.mt-s', { for: 'own-paste' }, 'One question per line', h('span.hint', 'To give the good answer too, put | after the question. Two columns copied from a spreadsheet also work.'), box),
    h('button.btn.secondary.sm.mt-s', { type: 'button', onclick: () => {
      const cases = parseLines(box.value);
      if (!cases.length) return toast('Paste at least one question first.', 'error');
      const room = MAX_OWN - filled().length;
      set([...filled(), ...cases.slice(0, room)]);
      box.value = '';
      if (cases.length > room) toast(`Added ${room}. A run can have up to ${MAX_OWN} questions.`, 'error');
    } }, 'Add these questions'));

  function update() {
    rows.forEach((r, i) => { r.title.textContent = `Question ${i + 1}`; r.remove.hidden = rows.length === 1; });
    add.disabled = rows.length >= MAX_OWN;
    count.textContent = `${filled().length} of up to ${MAX_OWN}`;
    onchange?.();
  }
  function addRow({ prompt = '', expected = '' } = {}) {
    const q = h('textarea', { rows: 2, maxlength: 4000, 'aria-label': 'Question', placeholder: 'Write the question exactly as the AI should get it', value: prompt, oninput: update });
    const a = h('textarea', { rows: 2, maxlength: 2000, 'aria-label': 'Good answer (optional)', placeholder: 'The correct answer, or what a good answer must include', value: expected });
    const row = { q, a, title: h('b.small'), remove: h('button.btn.ghost.sm', { type: 'button', onclick: () => { rows = rows.filter(r => r !== row); row.el.remove(); update(); } }, 'Remove') };
    row.el = h('div.own-row', h('div.row', { style: { justifyContent: 'space-between' } }, row.title, row.remove),
      h('div.grid.g2', h('label.field', 'Question', q), h('label.field', 'Good answer (optional)', a)));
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
    el: h('div.stack', h('div.row', h('b', 'Your questions'), count), list, h('div.row', add), paste,
      h('p.small.muted', 'If you leave the good answer empty, the judge decides from its own knowledge, so it can be wrong.')),
    set,
    // Question shorter than 3 characters, or a good answer without its question.
    problem: () => (!filled().length ? 'Write at least one question.'
      : rows.some(r => !r.q.value.trim() && r.a.value.trim()) ? 'One good answer has no question.'
        : filled().some(c => c.prompt.length < 3) ? 'A question needs at least 3 characters.' : null),
    get cases() { return filled(); },
  };
}

// ---------- On a finished run ----------
// Marks the stored answers with another judge, without asking the tested model again.
export function judgeAgainCard(run) {
  const slot = h('div.card-body', h('div.skeleton'));
  api('/redteam/suites').then(({ judges }) => {
    if (!judges.length) return slot.replaceChildren(alertBox('info', null, 'Connect the LLM you trust first. ', h('a', { href: '#/models' }, 'Connect your LLM')));
    const other = judges.find(j => j.id !== run.judge?.id && j.model !== run.target?.model);
    const select = judgeSelect(judges, other?.id);
    const btn = h('button.btn', { type: 'button', onclick: async () => {
      busy(btn, true, 'Starting…');
      try {
        const { id } = await api(`/redteam/runs/${run._id}/judge`, { method: 'POST', body: { judgeId: select.value, scoring: run.scoring === 'judge' ? 'judge' : 'both' } });
        go(`/runs/${id}`);
      } catch (err) {
        toast(err.message, 'error');
        busy(btn, false);
      }
    } }, icon('scale'), 'Mark with this judge');
    slot.replaceChildren(h('div.form-row', h('label.field', { for: 'judge' }, 'Judge model', select), h('div', { style: { alignSelf: 'end' } }, btn)),
      h('p.small.muted.mt-s', `The stored answers are used, so ${run.target?.label ?? 'the tested model'} is not asked again. The result is saved as a new run.`));
  }).catch(err => slot.replaceChildren(alertBox('critical', null, err.message)));
  return h('div.card.no-print', h('div.card-head', h('h2', run.judgeMetrics ? 'Ask another judge' : 'Mark these answers with an AI judge')), slot);
}
