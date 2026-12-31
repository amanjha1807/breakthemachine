import { describe, it, expect, vi, beforeEach } from 'vitest';
import { groundedCorrectFact } from '../src/pipeline/rules.js';

const evidence = [
  { id: 'e1', title: 'Eiffel Tower', snippet: 'The tower in Paris, France was completed in 1889 by the company of Gustave Eiffel.' },
  { id: 'e2', title: 'Lyon', snippet: 'Lyon is a city in France. It hosted a fair in 1914.' },
  { id: 'e3', title: 'नई दिल्ली', snippet: 'नई दिल्ली भारत की राजधानी है। मुंबई महाराष्ट्र की राजधानी है।' },
];
const check = (claim, correctFact, { verdict = 'CONTRADICTED', citedIds = ['e1'] } = {}) =>
  groundedCorrectFact(claim, { verdict, citedIds, correctFact }, evidence);

const DATE = 'The Eiffel Tower was completed in 1925.';

describe('groundedCorrectFact', () => {
  it('keeps a fact backed by the cited passage', () => {
    expect(check(DATE, 'The Eiffel Tower was completed in 1889.')).toBe('The Eiffel Tower was completed in 1889.');
  });
  it('drops a number that is not in the cited passage', () => {
    expect(check(DATE, 'The Eiffel Tower was completed in 1890.')).toBeNull();
  });
  it('ignores passages the judge did not cite', () => {
    expect(check(DATE, 'The Eiffel Tower was completed in 1914.')).toBeNull();
  });
  it('drops a name that is not in the cited passage', () => {
    expect(check('The Eiffel Tower is in Lyon.', 'The Eiffel Tower is in Paris, Germany.')).toBeNull();
    expect(check('The Eiffel Tower is in Lyon.', 'The Eiffel Tower is in Paris.')).toBe('The Eiffel Tower is in Paris.');
  });
  it('drops a fact that only repeats the claim', () => {
    expect(check('The Eiffel tower is in Paris.', 'The Eiffel Tower is in Paris')).toBeNull();
  });
  it('drops a sentence made mostly of words from outside the passage', () => {
    expect(check(DATE, 'Paris built it cheaply using recycled railway sleepers.')).toBeNull();
  });
  it('works for Hindi', () => {
    const opts = { citedIds: ['e3'] };
    expect(check('भारत की राजधानी मुंबई है।', 'भारत की राजधानी नई दिल्ली है।', opts)).toBe('भारत की राजधानी नई दिल्ली है।');
    expect(check('भारत की राजधानी मुंबई है।', 'भारत की राजधानी चेन्नई है।', opts)).toBeNull();
  });
  it('is only given for contradicted claims', () => {
    expect(check(DATE, 'The Eiffel Tower was completed in 1889.', { verdict: 'SUPPORTED' })).toBeNull();
    expect(check(DATE, null)).toBeNull();
  });
});

describe('judge and pipeline', () => {
  const answer = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../src/services/llm.js', () => ({ askJson: async () => ({ json: answer(), snapshot: 'test' }) }));
    vi.doMock('../src/services/evidence.js', () => ({ EvidenceUnavailable: class extends Error {}, findEvidence: async () => evidence }));
  });
  const run = async json => {
    answer.mockReturnValue(json);
    const { verifyClaim } = await import('../src/pipeline/analyze.js');
    return verifyClaim(DATE);
  };
  const base = { claimSays: '1925', sourceSays: '1889', verdict: 'CONTRADICTED', citedIds: ['e1'], explanation: 'x' };

  it('returns the correct fact with the verdict', async () => {
    expect(await run({ ...base, correctFact: 'The Eiffel Tower was completed in 1889.' }))
      .toMatchObject({ verdict: 'CONTRADICTED', correctFact: 'The Eiffel Tower was completed in 1889.' });
  });
  it('keeps the verdict when the correct fact is missing or malformed', async () => {
    expect(await run(base)).toMatchObject({ verdict: 'CONTRADICTED', correctFact: null });
    expect(await run({ ...base, correctFact: 1889 })).toMatchObject({ verdict: 'CONTRADICTED', correctFact: null });
  });
});
