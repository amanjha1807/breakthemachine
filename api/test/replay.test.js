import { describe, it, expect } from 'vitest';
import { SUITES } from '../src/redteam/suites/index.js';
import { verifyReplay } from '../src/redteam/replay.js';

function makeRun() {
  const suite = SUITES.arithmetic;
  const { cases, datasetSha256 } = suite.build({ seed: 7, count: 10 });
  const results = cases.map((c, i) => {
    const response = i === 0 ? 'The answer is 1' : String(c.expected);
    return { ...c, response, ...suite.grade(c, response) };
  });
  return { suite: 'arithmetic', suiteVersion: suite.version, seed: 7, count: 10, datasetSha256, target: { snapshot: 'x' }, results, metrics: suite.metrics(results) };
}

describe('verifyReplay', () => {
  it('reproduces an untouched run', () => {
    const r = verifyReplay(makeRun());
    expect(r.ok).toBe(true);
    expect(r.checks).toEqual({ prompts: true, dataset: true, metrics: true });
  });
  it('catches an edited answer', () => {
    const run = makeRun();
    run.results[0].response = String(run.results[0].expected);
    const r = verifyReplay(run);
    expect(r.ok).toBe(false);
    expect(r.checks.metrics).toBe(false);
  });
  it('catches an edited question', () => {
    const run = makeRun();
    run.results[1].prompt += ' extra';
    expect(verifyReplay(run).checks.prompts).toBe(false);
  });
  it('rejects junk', () => {
    expect(verifyReplay({ hello: 1 }).ok).toBe(false);
    expect(verifyReplay({ suite: 'nope', results: [] }).ok).toBe(false);
  });
});
