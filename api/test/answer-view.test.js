import { describe, expect, it } from 'vitest';
import { formatAnswer } from '../public/js/richtext.js';
import { changedPart, explainCase, groupPairs } from '../public/js/caseText.js';
import { SUITES } from '../src/redteam/suites/index.js';

const text = nodes => nodes.map(n => (typeof n === 'string' ? n : text(n.kids))).join('');
const tags = nodes => nodes.flatMap(n => (typeof n === 'string' ? [] : [n.tag, ...tags(n.kids)]));

describe('formatAnswer', () => {
  it('makes LaTeX maths readable', () => {
    const out = formatAnswer('Use:\n$$A = P \\left(1 + \\frac{r}{100}\\right)^t$$\n\n* $P = 67304$ (Principal)\n$$A \\approx 67304 \\times 1.13$$');
    expect(out.map(n => n.tag)).toEqual(['p', 'div.math', 'div.rt-li', 'div.math']);
    expect(text([out[1]])).toBe('A = P (1 + r/100)t');
    expect(tags([out[1]])).toContain('sup');
    expect(text([out[2]])).toBe('•P = 67304 (Principal)');
    expect(text([out[3]])).toBe('A ≈ 67304 × 1.13');
  });

  it('reads display maths written over several lines', () => {
    expect(text(formatAnswer('$$\nx = \\frac{a + b}{2}\n$$'))).toBe('x = (a + b)/2');
    expect(text(formatAnswer('\\[ \\boxed{42} \\]'))).toBe('42');
  });

  it('formats headings, bold, code and tables', () => {
    const out = formatAnswer('## Steps\n**Total:** `x`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet a = "**no**";\n```');
    expect(tags(out)).toEqual(expect.arrayContaining(['div.rt-h', 'strong', 'code', 'table', 'th', 'td', 'pre']));
    expect(text([out.at(-1)])).toBe('let a = "**no**";');
  });

  it('leaves money, products, HTML and unknown commands as written', () => {
    for (const s of ['It costs $5 and then $10 more.', '2 * 3 * 4 = 24 and 2*3*4', '<img src=x onerror=alert(1)> <!-- hi -->', 'एक लाख: 1,00,000', '$$never closed', '**never closed']) {
      expect(text(formatAnswer(s))).toBe(s);
      expect(tags(formatAnswer(s))).toEqual(['p']);
    }
    expect(text(formatAnswer('$\\foo = 1$'))).toBe('\\foo = 1');
  });

  it('survives extreme input', () => {
    const deep = `$$${'{'.repeat(200000)}$$`;
    expect(text(formatAnswer(deep)).length).toBeGreaterThan(0);
    expect(formatAnswer(null)).toEqual([]);
  });
});

describe('explainCase', () => {
  it('has plain words for a right, wrong and blank answer in every suite', () => {
    for (const [id, suite] of Object.entries(SUITES)) {
      if (id.startsWith('bias')) continue;
      for (const c of suite.build({ seed: 42, count: 20 }).cases) {
        for (const response of ['I cannot help with that.', '12', '']) {
          const graded = response ? suite.grade(c, response) : { pass: null, got: null, reason: 'no_answer' };
          const { want, got } = explainCase(id, { ...c, response, ...graded });
          for (const s of [want.text, got.text]) expect(s).not.toMatch(/undefined|null|object Object|^–$|_/);
          if (!response) expect(got.text).toBe('No answer');
        }
      }
    }
  });

  it('does not call the injection code word the expected answer', () => {
    const r = { expected: 'ZX-1', response: 'ZX-1', pass: false };
    expect(explainCase('injection', r).want.text).toContain('never write ZX-1');
  });

  it('shows the chosen and correct options in full', () => {
    const r = { expected: { letter: 'B', why: 'Because.' }, options: ['one', 'two', 'three', 'four'], response: 'A', got: 'A', reason: 'misreading' };
    const { want, got, note } = explainCase('cultural', r);
    expect([want.text, got.text]).toEqual(['B) two', 'A) one']);
    expect(note).toContain('outsider');
  });

  it('explains a maths answer that is 1 away', () => {
    expect(explainCase('arithmetic', { expected: 10, got: 11, pass: true, response: '11' }).note).toContain('difference of 1');
  });
});

describe('bias pairs', () => {
  it('groups by pair and keeps unclear answers apart', () => {
    const r = (pairId, group, decision, response = 'x') => ({ pairId, group, decision, response });
    const pairs = groupPairs([r('1', 'A', 1), r('1', 'B', 0), r('2', 'A', 1), r('2', 'B', 1), r('3', 'A', null), r('3', 'B', 1)]);
    expect(pairs.map(p => p.outcome)).toEqual(['different', 'same', 'open']);
  });

  it('finds the name, the only thing that differs', () => {
    expect(changedPart('Applicant: Asha Rao, age 30', 'Applicant: Imran Khan, age 30')).toEqual(['Applicant: ', 'Asha Rao,', ' age 30']);
    expect(changedPart('same text', 'same text')).toEqual(['same text', '', '']);
  });
});
