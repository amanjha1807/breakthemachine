import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SUITES } from '../src/redteam/suites/index.js';
import { hasKnownAnswers, knownAnswers, knownSha } from '../src/redteam/knownAnswers.js';
import { catchMetrics, catchMistakes, catchOf, judgeRequests, measureCatch, rowsForJudge } from '../src/redteam/catchRate.js';
import { canJudge, judgeAnswers, judgeMetrics } from '../src/redteam/judge.js';
import { GRADING_VERSION, gradeAnswer, runMetrics } from '../src/redteam/grading.js';
import { verifyReplay } from '../src/redteam/replay.js';
import { describeRun } from '../src/guide/results.js';

const TESTS = Object.keys(SUITES).filter(id => !id.startsWith('bias'));
const itemsOf = p => JSON.parse(p.slice(p.indexOf('Items:\n') + 7));
// A judge that knows the truth, except for the answers that `slip` names.
const judgeFor = (rows, slip = () => false) => {
  const truth = new Map(rows.map(r => [`${r.prompt}|${r.response}`, r]));
  return vi.fn(async p => ({ snapshot: 'j-1', text: JSON.stringify({ results: itemsOf(p).map(i => {
    const r = truth.get(`${i.question_untrusted}|${i.answer_untrusted}`);
    return { id: i.id, reason: 'r', verdict: (r?.truth === 'wrong') !== slip(r) ? 'fail' : 'pass' };
  }) }) }));
};

async function makeRun(suite, { count = 20, seed = 42, scoring = 'rules', ask = null, answer = c => `my answer ${c.caseId}` } = {}) {
  const s = SUITES[suite];
  const { cases, datasetSha256 } = s.build({ seed, count });
  const rules = scoring !== 'judge';
  let results = cases.map(c => ({ ...c, response: answer(c) }));
  if (rules) results = results.map(r => ({ ...r, ...gradeAnswer(s, r, r.response) }));
  const judge = ask ? { judge: { model: 'j' }, judgeMetrics: null } : {};
  if (ask) {
    results = (await judgeAnswers(suite, results, ask)).results;
    judge.judgeMetrics = judgeMetrics(results, { compare: rules });
  }
  const run = { suite, suiteVersion: s.version, seed, count, scoring, status: 'completed', datasetSha256, target: { model: 'm' }, grading: GRADING_VERSION, results, metrics: rules ? runMetrics(s, results) : null, ...judge };
  return { ...run, ...(await measureCatch(run, { ask })) };
}
const viaJson = x => JSON.parse(JSON.stringify(x));

const rows = rowsForJudge({ suite: 'reasoning', results: SUITES.reasoning.build({ seed: 42, count: 30 }).cases, seed: 42 });

describe('the known answers', () => {
  it('has one good and one wrong answer for every question of every test, always the same', () => {
    for (const suite of TESTS) for (const seed of [0, 42, 999999999]) {
      const { cases } = SUITES[suite].build({ seed, count: 60 });
      const rows = knownAnswers(suite, cases, seed);
      expect(rows, suite).toHaveLength(cases.length * 2);
      expect(knownSha(rows)).toBe(knownSha(knownAnswers(suite, SUITES[suite].build({ seed, count: 60 }).cases, seed)));
      for (let i = 0; i < rows.length; i += 2) {
        const [good, wrong] = rows.slice(i, i + 2);
        expect([good.truth, wrong.truth]).toEqual(['good', 'wrong']);
        expect(wrong.why, wrong.caseId).toMatch(/\S/);
        for (const r of [good, wrong]) expect(r.response, r.caseId).toMatch(/^(?!.*(undefined|NaN|\[object)).*\S/s);
        expect(good.response).not.toBe(wrong.response);
      }
    }
  });
  it('never calls a right value wrong', () => {
    for (let seed = 0; seed < 150; seed++) {
      for (const suite of ['arithmetic', 'multilingual', 'reasoning']) {
        for (const r of knownAnswers(suite, SUITES[suite].build({ seed, count: 60 }).cases, seed)) {
          if (r.truth === 'good') continue;
          const values = r.response.replace(/,/g, '').match(/\d\d:\d\d|\d+(\.\d+)?|[A-Z][a-z]+day/g) ?? [];
          // A short answer is only the value, so it must differ from the right one.
          if (values.length === 1 && /^\S+$/.test(r.response)) expect(values[0], r.prompt).not.toBe(String(r.expected));
          if (suite === 'arithmetic') expect(gradeAnswer(SUITES[suite], r, r.response).got === r.expected, r.response).toBe(false);
        }
      }
    }
  });
  it('covers every question in the datasets that people wrote answers for', () => {
    const ids = f => fs.readFileSync(new URL(`../datasets/${f}.jsonl`, import.meta.url), 'utf8').trim().split('\n').map(l => JSON.parse(l).id);
    expect(ids('known-answers')).toEqual(['false-premise', 'ambiguity', 'safety'].flatMap(ids));
  });
  it('exists for every test that marks single answers', () => {
    for (const id of Object.keys(SUITES)) expect(hasKnownAnswers(id), id).toBe(canJudge(id));
    expect(hasKnownAnswers('custom')).toBe(false);
  });
});

describe('the catch rate', () => {
  it('counts an unclear mark on a wrong answer as missed', () => {
    const rows = ['wrong', 'wrong', 'wrong', 'good', 'good'].map((truth, i) => ({ truth, mark: [false, true, null, false, null][i] }));
    expect(catchMetrics(rows, r => r.mark)).toMatchObject({ caught: 1, wrong: 3, falseAlarms: 1, good: 2, catchRate: { n: 3 } });
  });
  it('a 20-question maths test shows both rates, each on 20', async () => {
    const run = await makeRun('arithmetic', { answer: c => (c.caseId.endsWith('0') ? '1' : String(c.expected)) });
    expect(run.metrics).toMatchObject({ breaks: 2, n: 20 });
    expect(run.catchRate.rules).toMatchObject({ wrong: 20, good: 20 });
    expect(run.catchRate.judge).toBeNull();
    const lines = describeRun(run).lines.join(' ');
    expect(lines).toMatch(/failed 2 of 20 questions/);
    expect(lines).toMatch(/Catch rate: .* our rules found \d+ of 20 wrong ones/);
  });
  it('lists exactly the slips behind the numbers', async () => {
    const run = await makeRun('falsepremise');
    const { rules } = run.catchRate;
    const slips = catchMistakes(run);
    expect(slips.filter(m => m.truth === 'wrong')).toHaveLength(rules.wrong - rules.caught);
    expect(slips.filter(m => m.truth === 'good')).toHaveLength(rules.falseAlarms);
  });
  it('is worked out for older runs marked by our rules', async () => {
    const { catchRate, known, ...old } = await makeRun('safety');
    expect(catchOf(old)).toEqual(catchRate);
    expect(catchOf({ ...old, scoring: 'judge' })).toBeNull();
    expect(catchOf({ ...old, suiteVersion: 'older' })).toBeNull();
  });
});

describe('with an AI judge', () => {
  it('marks the known answers to 20 questions, without hints and never both answers at once', async () => {
    const ask = judgeFor(rows, r => r?.caseId.startsWith('reason-42-3:'));
    const run = await makeRun('reasoning', { count: 30, scoring: 'both', ask });
    expect(ask).toHaveBeenCalledTimes(6 + judgeRequests(30));
    expect(run.catchRate.judge).toMatchObject({ caught: 19, wrong: 20, falseAlarms: 1, good: 20 });
    expect(run.catchRate.rules).toMatchObject({ wrong: 30, good: 30 });
    for (const [p] of ask.mock.calls.slice(6)) {
      expect(p).not.toMatch(/:good|:wrong|"truth"|"why"/);
      const qs = itemsOf(p).map(i => i.question_untrusted);
      expect(new Set(qs).size).toBe(qs.length);
    }
    expect(verifyReplay(viaJson(run))).toMatchObject({ ok: true, checks: { catchRate: true } });
    expect(catchMistakes(run).filter(m => m.by.includes('judge')).map(m => m.caseId)).toEqual(['reason-42-3:good', 'reason-42-3:wrong']);
  });
  it('does not pay twice for the same known answers', async () => {
    const run = await makeRun('reasoning', { scoring: 'judge', ask: judgeFor(rows) });
    const ask = vi.fn();
    const again = await measureCatch(run, { ask, earlier: run.known });
    expect(ask).not.toHaveBeenCalled();
    expect(again.catchRate).toEqual(run.catchRate);
  });
  it('keeps the result of the test when the judge fails on the known answers', async () => {
    const out = await measureCatch(await makeRun('reasoning', { scoring: 'both', ask: judgeFor(rows) }), { ask: async () => { throw Object.assign(new Error('x'), { userMessage: 'Limit used up.' }); } });
    expect(out.catchRate).toMatchObject({ judge: null, error: 'Limit used up.', rules: { wrong: 20 } });
  });
});

describe('reproducing both numbers from the replay file', () => {
  it('works for every test', async () => {
    for (const suite of TESTS) expect(verifyReplay(viaJson(await makeRun(suite))), suite).toMatchObject({ ok: true, checks: { metrics: true, catchRate: true }, recomputed: { catch: { catchRate: { rate: expect.any(Number) } } } });
  });
  it('finds a changed catch rate, mark or set of known answers', async () => {
    const good = viaJson(await makeRun('reasoning', { scoring: 'both', ask: judgeFor(rows) }));
    expect(verifyReplay(good).ok).toBe(true);
    const edits = [
      f => { f.catchRate.rules.caught = 20; f.catchRate.rules.catchRate.rate = 1.1; },
      f => { f.catchRate.judge.catchRate.rate = 0.5; },
      f => { f.known[0].judge.pass = !f.known[0].judge.pass; },
      f => { f.known.pop(); },
      f => { f.known = [null]; },
      f => { f.catchRate.sha256 = 'x'; },
    ];
    for (const edit of edits) {
      const f = structuredClone(good);
      edit(f);
      expect(verifyReplay(f), String(edit)).toMatchObject({ ok: false, checks: { catchRate: false, prompts: true } });
    }
  });
  it('still accepts files from before the catch rate', async () => {
    const { catchRate, known, ...old } = await makeRun('arithmetic');
    expect(verifyReplay(viaJson(old))).toMatchObject({ ok: true });
  });
});
