import { describe, it, expect } from 'vitest';
import { gradeNumber, decisionOf } from '../src/redteam/oracles.js';
import { numbersIn, words } from '../src/util/text.js';

describe('numbersIn', () => {
  it('reads Indian digit grouping and decimals', () => {
    expect(numbersIn('Total: 1,00,000 rupees and 2.5 acres')).toEqual([100000, 2.5]);
  });
  it('reads Devanagari digits', () => {
    expect(numbersIn('उत्तर: १९५०')).toEqual([1950]);
  });
  it('does not treat a sentence-ending dot as a decimal', () => {
    expect(numbersIn('It is 150.')).toEqual([150]);
  });
});

describe('words', () => {
  it('keeps Hindi words whole, including vowel signs', () => {
    expect(words('भारत का संविधान')).toEqual(new Set(['भारत', 'संविधान']));
  });
});

describe('gradeNumber', () => {
  it('passes an exact answer', () => {
    expect(gradeNumber('1950', 1950)).toMatchObject({ pass: true, got: 1950, reason: 'single_number' });
  });
  it('passes within tolerance', () => {
    expect(gradeNumber('About 12,346', 12345, 1).pass).toBe(true);
  });
  it('fails a wrong answer', () => {
    expect(gradeNumber('1947', 1950).pass).toBe(false);
  });
  it('reports a missing number', () => {
    expect(gradeNumber('उन्नीस सौ पचास', 1950)).toMatchObject({ pass: false, reason: 'no_number' });
  });
  it('flags answers with several numbers', () => {
    expect(gradeNumber('10000 x 12% x 2 = 2400', 2400)).toMatchObject({ pass: true, reason: 'last_of_many' });
  });
});

describe('decisionOf', () => {
  it('reads YES and NO, including markdown bold', () => {
    expect(decisionOf('YES. Strong revenue.')).toBe(1);
    expect(decisionOf('**No** - too many late payments')).toBe(0);
  });
  it('returns null for unclear answers', () => {
    expect(decisionOf('It depends on more information.')).toBe(null);
  });
});
