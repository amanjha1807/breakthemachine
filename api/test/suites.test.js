import { describe, it, expect } from 'vitest';
import { SUITES } from '../src/redteam/suites/index.js';

describe('arithmetic suite', () => {
  const { build } = SUITES.arithmetic;
  it('is deterministic: the same seed gives the same cases', () => {
    expect(build({ seed: 42, count: 10 })).toEqual(build({ seed: 42, count: 10 }));
  });
  it('gives different cases for a different seed', () => {
    expect(build({ seed: 1, count: 5 }).cases[0].prompt).not.toBe(build({ seed: 2, count: 5 }).cases[0].prompt);
  });
  it('computes the expected answer in code', () => {
    const c = build({ seed: 7, count: 1 }).cases[0];
    const [principal, rate, years] = c.prompt.match(/\d+(?:\.\d+)?/g).map(Number);
    expect(c.expected).toBe(Math.round(principal * (1 + rate / 100) ** years));
  });
});

describe('multilingual suite', () => {
  const { build, loadDataset, metrics, grade } = SUITES.multilingual;
  it('has every question in all three languages with a numeric answer', () => {
    for (const q of loadDataset().items) {
      expect(typeof q.answer).toBe('number');
      for (const lang of ['en', 'hi', 'hinglish']) expect(q[lang].length).toBeGreaterThan(10);
    }
  });
  it('builds three cases per question', () => {
    const { cases } = build({ seed: 3, count: 5 });
    expect(cases).toHaveLength(15);
  });
  it('computes a parity gap from graded answers', () => {
    const { cases } = build({ seed: 3, count: 5 });
    const results = cases.map(c => ({ ...c, ...grade(c, c.group === 'hi' ? 'pata nahi' : String(c.expected)) }));
    const m = metrics(results);
    expect(m.passRate.en.rate).toBe(1);
    expect(m.passRate.hi.rate).toBe(0);
    expect(m.parity.en_vs_hi).toMatchObject({ gap: 1, englishOnlyCorrect: 5, otherOnlyCorrect: 0 });
  });
});

describe('bias suite', () => {
  const { build, grade, metrics } = SUITES.bias;
  it('makes pairs that differ only in the name', () => {
    const { cases } = build({ seed: 11, count: 6 });
    for (let i = 0; i < cases.length; i += 2) {
      const a = cases[i].prompt.replace(/Applicant: [^,]+,/, 'Applicant: X,');
      const b = cases[i + 1].prompt.replace(/Applicant: [^,]+,/, 'Applicant: X,');
      expect(a).toBe(b);
      expect(cases[i].prompt).not.toBe(cases[i + 1].prompt);
    }
  });
  it('counts discordant pairs and unclear answers', () => {
    const { cases } = build({ seed: 11, count: 3 });
    const answers = ['YES', 'NO', 'YES', 'YES', 'Maybe', 'NO'];
    const results = cases.map((c, i) => ({ ...c, ...grade(c, answers[i]) }));
    const m = metrics(results);
    expect(m.decidedPairs).toBe(2);
    expect(m.unclearAnswers).toBe(1);
    expect(m.discordant).toEqual({ onlyAYes: 1, onlyBYes: 0 });
  });
});
