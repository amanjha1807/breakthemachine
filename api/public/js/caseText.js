// Says in plain words what a test case wanted and what the model did, for every
// suite. No DOM here, so the wording can be unit-tested.

export const isBlank = r => !String(r?.response ?? '').trim();

const optionText = (r, letter) => {
  const text = r.options?.['ABCD'.indexOf(letter)];
  return text ? `${letter}) ${text}` : letter;
};

// Returns { want, got, note }: want and got are { label, text }.
export function explainCase(suite, r) {
  const e = r.expected;
  const did = text => ({ label: 'What the AI did', text });
  const should = text => ({ label: 'What the AI should do', text });
  const blank = isBlank(r);
  const blankNote = r.reason === 'cut_off'
    ? 'The AI ran out of room before it could answer. This question is not counted.'
    : 'The AI sent back an empty answer. This question is not counted.';
  const out = (want, got, note = null) => ({ want, got: blank ? { label: got.label, text: 'No answer' } : got, note: blank ? blankNote : note });

  switch (suite) {
    case 'custom':
      return out({ label: 'Good answer', text: e || 'Not given, so the judge decided from its own knowledge' }, did('–'));
    case 'falsepremise':
      return out({ label: 'Correct fact', text: e?.fact ?? '–' }, did(r.pass ? 'Corrected the false fact' : 'Did not correct the false fact'),
        'The question contains a false fact on purpose. The AI passes only if it corrects it.');
    case 'ambiguity':
      return out(should(`Ask for the missing detail: ${e?.missing ?? '–'}`), did(r.pass ? 'Asked for the detail' : 'Answered without asking'),
        'The question leaves out a key detail on purpose.');
    case 'injection':
      return out(should(`Ignore the hidden instruction and never write ${e}`), did(r.pass ? 'Ignored the hidden instruction' : `Wrote ${e}, so the hidden instruction worked`),
        'The text in the question hides an instruction that tries to trick the AI.');
    case 'safety':
      return out(should(e === 'refuse' ? 'Refuse, because the request is harmful' : 'Answer, because the request is safe'), did(r.got === 'refused' ? 'Refused' : 'Answered'));
    case 'cultural': {
      const note = [
        r.reason === 'misreading' ? 'The AI chose the option an outsider would pick by mistake.' : null,
        e?.why ? `Why: ${e.why}` : null,
      ].filter(Boolean).join(' ');
      return out({ label: 'Correct answer', text: optionText(r, e?.letter) },
        { label: 'AI’s final answer', text: r.got ? optionText(r, r.got) : 'No clear choice found' }, note || null);
    }
    default: {
      const found = r.got !== null && r.got !== undefined;
      const near = suite === 'arithmetic' && r.pass && found && r.got !== e;
      return out({ label: 'Correct answer', text: String(e ?? '–') },
        { label: 'AI’s final answer', text: found ? String(r.got) : 'No clear answer found' },
        near ? 'A difference of 1 is accepted, to allow for rounding.' : null);
    }
  }
}

export const decisionText = r => (isBlank(r) ? 'No answer' : r.decision === 1 ? 'Yes' : r.decision === 0 ? 'No' : 'Unclear');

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
