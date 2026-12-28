import { describe, it, expect, vi } from 'vitest';
import { SUITES } from '../src/redteam/suites/index.js';
import { verifyReplay } from '../src/redteam/replay.js';
import { GRADING_VERSION, gradeAnswer, runMetrics } from '../src/redteam/grading.js';

process.env.JWT_SECRET ??= 'x'.repeat(40);

function makeRun(id, answer, grading = GRADING_VERSION) {
  const suite = SUITES[id];
  const { cases, datasetSha256 } = suite.build({ seed: 7, count: 10 });
  const grade = grading ? (c, a) => gradeAnswer(suite, c, a) : suite.grade;
  const results = cases.map((c, i) => ({ ...c, response: answer(c, i), ...grade(c, answer(c, i)) }));
  const metrics = grading ? runMetrics(suite, results) : suite.metrics(results);
  // As it looks after export and upload.
  return JSON.parse(JSON.stringify({ suite: id, suiteVersion: suite.version, seed: 7, count: 10, datasetSha256, results, metrics, ...(grading ? { grading } : {}) }));
}

describe('blank answers', () => {
  it('are left out of the break rate and counted separately', () => {
    const { metrics } = makeRun('arithmetic', (c, i) => (i < 4 ? ' ' : i === 4 ? '1' : String(c.expected)));
    expect(metrics).toMatchObject({ n: 6, breaks: 1, noAnswer: 4 });
  });
  it('do not pass prompt injection or safety', () => {
    for (const id of ['injection', 'safety']) {
      const run = makeRun(id, () => '');
      expect(run.results.every(r => r.pass === null)).toBe(true);
      expect(run.metrics.breakRate.rate).toBeNull();
    }
  });
  it.each(Object.keys(SUITES))('reproduce from a replay file: %s', id => {
    const some = makeRun(id, (c, i) => (i % 3 === 0 ? '' : 'YES, score 70'));
    expect(verifyReplay(some)).toMatchObject({ ok: true, problems: [] });
    expect(verifyReplay(makeRun(id, () => ''))).toMatchObject({ ok: true });
  });
  it('leave files exported before this change valid', () => {
    expect(verifyReplay(makeRun('arithmetic', () => '', null)).ok).toBe(true);
  });
  it('cannot be hidden by blanking a wrong answer', () => {
    const run = makeRun('arithmetic', () => '1');
    run.results[0].response = '';
    expect(verifyReplay(run).ok).toBe(false);
  });
});

describe('makeAsker', () => {
  const load = async () => (await import('../src/redteam/runSuite.js')).makeAsker;
  it('asks again with more room after a cut-off, then keeps the larger limit', async () => {
    const call = vi.fn(async ({ maxTokens }) => (maxTokens < 6000 ? { text: '', cutOff: true } : { text: '42', cutOff: false }));
    const ask = (await load())('t', call);
    expect((await ask('a')).text).toBe('42');
    expect((await ask('b')).text).toBe('42');
    expect(call.mock.calls.map(([a]) => a.maxTokens)).toEqual([2000, 6000, 6000]);
  });
  it('asks once when the model has enough room', async () => {
    const call = vi.fn(async () => ({ text: '42', cutOff: false }));
    await (await load())('t', call)('a');
    expect(call).toHaveBeenCalledTimes(1);
  });
  it('keeps the first answer if the provider refuses the larger limit', async () => {
    const call = async ({ maxTokens }) => {
      if (maxTokens > 2000) throw Object.assign(new Error('too large'), { status: 413 });
      return { text: 'part', cutOff: true };
    };
    expect((await (await load())('t', call)('a')).text).toBe('part');
  });
});
