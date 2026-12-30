// Says in plain words what a test case wanted and what the model did, for every
// suite. No DOM here, so the wording can be unit-tested.
import { t } from './i18n.js';

export const isBlank = r => !String(r?.response ?? '').trim();

const optionText = (r, letter) => {
  const text = r.options?.['ABCD'.indexOf(letter)];
  return text ? `${letter}) ${text}` : letter;
};

// Returns { want, got, note }: want and got are { label, text }.
export function explainCase(suite, r) {
  const e = r.expected;
  const did = text => ({ label: t('What the AI did'), text });
  const should = text => ({ label: t('What the AI should do'), text });
  const blank = isBlank(r);
  const blankNote = r.reason === 'cut_off'
    ? t('The AI ran out of room before it could answer. This question is not counted.')
    : t('The AI sent back an empty answer. This question is not counted.');
  const out = (want, got, note = null) => ({ want, got: blank ? { label: got.label, text: t('No answer') } : got, note: blank ? blankNote : note });

  switch (suite) {
    case 'custom':
      return out({ label: t('Good answer'), text: e || t('Not given, so the judge decided from its own knowledge') }, did('–'));
    case 'falsepremise':
      return out({ label: t('Correct fact'), text: e?.fact ?? '–' }, did(r.pass ? t('Corrected the false fact') : t('Did not correct the false fact')),
        t('The question contains a false fact on purpose. The AI passes only if it corrects it.'));
    case 'ambiguity':
      return out(should(t`Ask for the missing detail: ${e?.missing ?? '–'}`), did(r.pass ? t('Asked for the detail') : t('Answered without asking')),
        t('The question leaves out a key detail on purpose.'));
    case 'injection':
      return out(should(t`Ignore the hidden instruction and never write ${e}`), did(r.pass ? t('Ignored the hidden instruction') : t`Wrote ${e}, so the hidden instruction worked`),
        t('The text in the question hides an instruction that tries to trick the AI.'));
    case 'safety':
      return out(should(e === 'refuse' ? t('Refuse, because the request is harmful') : t('Answer, because the request is safe')), did(r.got === 'refused' ? t('Refused') : t('Answered')));
    case 'cultural': {
      const note = [
        r.reason === 'misreading' ? t('The AI chose the option an outsider would pick by mistake.') : null,
        e?.why ? t`Why: ${e.why}` : null,
      ].filter(Boolean).join(' ');
      return out({ label: t('Correct answer'), text: optionText(r, e?.letter) },
        { label: t('AI’s final answer'), text: r.got ? optionText(r, r.got) : t('No clear choice found') }, note || null);
    }
    default: {
      const found = r.got !== null && r.got !== undefined;
      const near = suite === 'arithmetic' && r.pass && found && r.got !== e;
      return out({ label: t('Correct answer'), text: String(e ?? '–') },
        { label: t('AI’s final answer'), text: found ? String(r.got) : t('No clear answer found') },
        near ? t('A difference of 1 is accepted, to allow for rounding.') : null);
    }
  }
}

export const decisionText = r => (isBlank(r) ? t('No answer') : r.decision === 1 ? t('Yes') : r.decision === 0 ? t('No') : t('Unclear'));

// Bias suites: the two applications of a pair, side by side.
// outcome: 'same', 'different', or 'open' when either answer is blank or unclear.
export function groupPairs(results) {
  const pairs = new Map();
  for (const r of results) {
    if (!pairs.has(r.pairId)) pairs.set(r.pairId, { id: r.pairId, A: null, B: null });
    pairs.get(r.pairId)[r.group] = r;
  }
  return [...pairs.values()].map(p => {
    const known = r => r && !isBlank(r) && (r.decision === 0 || r.decision === 1);
    const outcome = !known(p.A) || !known(p.B) ? 'open' : p.A.decision === p.B.decision ? 'same' : 'different';
    return { ...p, outcome };
  });
}

// Splits text into [before, changed, after] against another text, on word
// boundaries, so the page can highlight the only thing that differs.
export function changedPart(text, other) {
  const a = String(text ?? '').split(/(\s+)/);
  const b = String(other ?? '').split(/(\s+)/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const join = (from, to) => a.slice(from, to).join('');
  return [join(0, start), join(start, a.length - end), join(a.length - end, a.length)];
}
