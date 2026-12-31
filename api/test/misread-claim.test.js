import { describe, it, expect, vi, beforeEach } from 'vitest';
import { contradictionProblem } from '../src/pipeline/rules.js';

// Seen with a real judge model: a true claim about Apollo 11 was called false because
// the judge argued against "Apollo 13", which the claim never said.
const CLAIM = "The first successful human landing on the Moon occurred during NASA's Apollo 11 mission in July 1969.";
const evidence = [{ id: 'e1', title: 'Apollo 11', snippet: 'Apollo 11 (July 16–24, 1969) was the American spaceflight that first landed humans on the Moon.' }];
const misread = {
  verdict: 'CONTRADICTED', citedIds: ['e1'], correctFact: null,
  explanation: 'The passages say Apollo 11, not Apollo 13, was the first successful human Moon landing in July 1969.',
};
const supported = { verdict: 'SUPPORTED', citedIds: ['e1'], explanation: 'The passage says so.' };

describe('contradictionProblem', () => {
  const problem = (claim, extra) => contradictionProblem(claim, { ...misread, ...extra }, evidence);

  it('rejects a wrong value that the claim does not contain', () => {
    expect(problem(CLAIM, { claimSays: 'Apollo 13', sourceSays: 'Apollo 11' })).toMatch(/claimSays/);
    expect(problem(CLAIM, {})).toMatch(/claimSays/);
    expect(problem('It was Apollo 110.', { claimSays: 'Apollo 11', sourceSays: 'x' })).toMatch(/claimSays/);
  });
  it('rejects a contradiction between two equal values', () => {
    expect(problem(CLAIM, { claimSays: 'Apollo 11', sourceSays: 'apollo 11.' })).toMatch(/same/);
    expect(problem(CLAIM, { claimSays: 'Apollo 11', sourceSays: 'another', correctFact: CLAIM })).toMatch(/repeats/);
  });
  it('rejects a number that is in neither the claim nor a passage', () => {
    expect(problem(CLAIM, { claimSays: 'Apollo 11', sourceSays: 'the first landing' })).toMatch(/13/);
  });
  it('accepts a real contradiction, also in Hindi', () => {
    expect(problem(CLAIM.replace('11', '13'), { claimSays: 'Apollo 13', sourceSays: 'Apollo 11' })).toBeNull();
    expect(problem('चाँद पर पहला इंसान १९७२ में उतरा।', { claimSays: '1972', sourceSays: '1969', explanation: '1969, not 1972.' })).toBeNull();
  });
  it('ignores other verdicts', () => expect(contradictionProblem(CLAIM, supported, evidence)).toBeNull());
});

describe('verifyClaim with a judge that misreads the claim', () => {
  const ask = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    ask.mockReset();
    vi.doMock('../src/services/llm.js', () => ({ askJson: async args => ({ json: ask(args), snapshot: 'test' }) }));
    vi.doMock('../src/services/evidence.js', () => ({ EvidenceUnavailable: class extends Error {}, findEvidence: async () => evidence }));
  });
  const run = async claim => (await import('../src/pipeline/analyze.js')).verifyClaim(claim);

  it('asks again and uses the corrected verdict', async () => {
    ask.mockReturnValueOnce(misread).mockReturnValueOnce(supported);
    expect(await run(CLAIM)).toMatchObject({ verdict: 'SUPPORTED' });
    expect(ask.mock.calls[1][0].system).toContain('claimSays was not copied');
  });
  it('gives no verdict when the second answer is wrong too', async () => {
    ask.mockReturnValue(misread);
    expect(await run(CLAIM)).toMatchObject({ verdict: 'INSUFFICIENT_EVIDENCE', sources: [] });
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('still catches a wrong claim, with one request', async () => {
    ask.mockReturnValue({ ...misread, claimSays: 'Apollo 13', sourceSays: 'Apollo 11' });
    expect(await run(CLAIM.replace('11', '13'))).toMatchObject({ verdict: 'CONTRADICTED' });
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
