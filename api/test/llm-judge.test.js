import { describe, expect, it, vi } from 'vitest';
import { SUITES } from '../src/redteam/suites/index.js';
import { canJudge, judgeAnswers, judgeMetrics, makeBatches, readVerdicts, shorten } from '../src/redteam/judge.js';
import { GRADING_VERSION, gradeAnswer, runMetrics } from '../src/redteam/grading.js';
import { verifyReplay } from '../src/redteam/replay.js';
import { CustomRun, RunCreate } from '../src/schemas.js';

const itemsOf = prompt => JSON.parse(prompt.slice(prompt.indexOf('Items:\n') + 7));
const reply = (items, verdict) => JSON.stringify({ results: items.map(i => ({ id: i.id, reason: 'Because.', verdict: verdict(i) })) });
const judgeSaying = verdict => vi.fn(async prompt => ({ text: reply(itemsOf(prompt), verdict), snapshot: 'j-1' }));
const answers = n => Array.from({ length: n }, (_, i) => ({ caseId: `c${i}`, prompt: `Question ${i}`, expected: null, response: `Answer ${i}` }));

describe('reading verdicts', () => {
  it('accepts fences, thinking text and a bare single answer', () => {
    expect(readVerdicts('```json\n{"results":[{"id":1,"verdict":"PASS","reason":"ok"}]}\n```', 1).get(1)).toEqual({ pass: true, reason: 'ok' });
    expect(readVerdicts('<think>{maybe}</think>{"results":[{"id":2,"verdict":"fail"}]}', 2).get(2).pass).toBe(false);
    expect(readVerdicts('{"verdict":"unsure","reason":"hm"}', 1).get(1).pass).toBeNull();
  });
  it('leaves out junk, unknown numbers and answers marked twice', () => {
    expect(readVerdicts('I think they are all fine', 2).size).toBe(0);
    const v = readVerdicts('{"results":[{"id":1,"verdict":"pass"},{"id":1,"verdict":"fail"},{"id":1,"verdict":"pass"},{"id":9,"verdict":"pass"},{"id":2,"verdict":"great"}]}', 2);
    expect(v.size).toBe(0);
  });
});

describe('judging a run', () => {
  it('marks several answers in one request and skips blank ones', async () => {
    const results = answers(12);
    results[3].response = ' ';
    const ask = judgeSaying(i => (i.answer_untrusted.endsWith('5') ? 'fail' : 'pass'));
    const out = await judgeAnswers('custom', results, ask);
    expect(ask).toHaveBeenCalledTimes(3); // 11 answers, 5 at a time
    expect(out.snapshot).toBe('j-1');
    expect(out.results.filter(r => r.judge.pass === false).map(r => r.caseId)).toEqual(['c5']);
    expect(judgeMetrics(out.results)).toMatchObject({ n: 11, breaks: 1, noAnswer: 1, noVerdict: 0 });
  });
  it('asks alone about an answer the judge skipped', async () => {
    const ask = vi.fn(async prompt => {
      const items = itemsOf(prompt);
      return { text: reply(items.length > 1 ? items.filter(i => i.id !== 2) : items, () => 'pass'), snapshot: 'j' };
    });
    const { results } = await judgeAnswers('custom', answers(3), ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(results.every(r => r.judge.pass)).toBe(true);
  });
  it('stops early when the judge cannot follow the format', async () => {
    const ask = vi.fn(async () => ({ text: 'Looks good!' }));
    await expect(judgeAnswers('custom', answers(20), ask)).rejects.toMatchObject({ permanent: true });
    expect(ask).toHaveBeenCalledTimes(6);
  });
  it('gives every suite a criterion, and the answer key where there is one', async () => {
    for (const [id, suite] of Object.entries(SUITES)) {
      expect(canJudge(id)).toBe(!id.startsWith('bias'));
      if (!canJudge(id)) continue;
      const cases = suite.build({ seed: 42, count: 20 }).cases.map(c => ({ ...c, response: 'x' }));
      const seen = [];
      await judgeAnswers(id, cases, async p => { const items = itemsOf(p); seen.push(...items); return { text: reply(items, () => 'pass') }; });
      expect(seen).toHaveLength(cases.length);
      for (const i of seen) expect(`${i.criterion} ${i.reference ?? ''}`).not.toMatch(/undefined|null|object Object/);
    }
  });
  it('keeps requests small, and keeps the end of a long answer', () => {
    const batches = makeBatches(Array.from({ length: 6 }, (_, index) => ({ index, item: { t: 'x'.repeat(3000) } })));
    expect(batches.map(b => b.length)).toEqual([2, 2, 2]);
    const s = shorten(`${'a'.repeat(9000)} Answer: B`);
    expect(s.length).toBeLessThan(5100);
    expect(s.endsWith('Answer: B')).toBe(true);
  });
  it('counts how often the judge and the rules agree', () => {
    const r = (pass, judge) => ({ response: 'x', pass, judge: { pass: judge } });
    expect(judgeMetrics([r(true, true), r(true, false), r(false, true), r(false, null)], { compare: true })).toMatchObject({
      n: 3, noVerdict: 1, agreement: { n: 3, agree: 1, onlyJudgeFails: 1, onlyRulesFail: 1 },
    });
  });
});

describe('replay files with a judge', () => {
  async function exported(scoring, id = 'reasoning') {
    const suite = SUITES[id];
    const { cases, datasetSha256 } = suite ? suite.build({ seed: 7, count: 10 }) : { cases: answers(10), datasetSha256: null };
    const rules = scoring === 'both';
    const graded = cases.map(c => ({ ...c, response: 'Monday', ...(rules ? gradeAnswer(suite, c, 'Monday') : {}) }));
    const { results } = await judgeAnswers(id, graded, judgeSaying(i => (i.id === 1 ? 'fail' : 'pass')));
    return JSON.parse(JSON.stringify({
      suite: id, suiteVersion: suite?.version ?? null, seed: 7, count: 10, datasetSha256, grading: GRADING_VERSION, scoring, judge: { label: 'J' },
      results, metrics: rules ? runMetrics(suite, results) : null, judgeMetrics: judgeMetrics(results, { compare: rules }),
    }));
  }
  it.each([['both', 'reasoning'], ['judge', 'reasoning'], ['judge', 'custom']])('reproduce: %s on %s', async (scoring, id) => {
    const run = await exported(scoring, id);
    expect(verifyReplay(run)).toMatchObject({ ok: true, problems: [], judge: { label: 'J' } });
    run.results[0].judge.pass = true;
    expect(verifyReplay(run).ok).toBe(false);
  });
  it('need the judge numbers when code did not mark the run', async () => {
    const run = await exported('judge');
    delete run.judgeMetrics;
    expect(verifyReplay(run).ok).toBe(false);
  });
});

describe('requests', () => {
  it('need a judge unless the rules mark the run', () => {
    expect(RunCreate.parse({ suite: 'safety' }).scoring).toBe('rules');
    expect(RunCreate.safeParse({ suite: 'safety', scoring: 'judge' }).success).toBe(false);
    expect(RunCreate.safeParse({ suite: 'safety', scoring: 'both', judgeId: 'my-1' }).success).toBe(true);
  });
  it('accept own questions with or without a good answer', () => {
    const ok = { targetIds: ['a'], judgeId: 'b' };
    expect(CustomRun.parse({ ...ok, cases: [{ prompt: ' Capital of India? ' }] }).cases).toEqual([{ prompt: 'Capital of India?', expected: '' }]);
    expect(CustomRun.safeParse({ ...ok, cases: [] }).success).toBe(false);
  });
});
