import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.JWT_SECRET ??= 'x'.repeat(40); });
vi.mock('../src/services/llm.js', () => ({ askTarget: vi.fn() }));
const { askTarget } = await import('../src/services/llm.js');
const { changedMarks, loadBenchmark, markByRules, rateMetrics, ratesFile } = await import('../src/bench/rates.js');
const { measureRates } = await import('../src/bench/measureRates.js');
const { verifyReplay } = await import('../src/redteam/replay.js');
const { canJudge } = await import('../src/redteam/judge.js');

const bench = loadBenchmark();
const answers = truth => new Map(bench.known.filter(r => r.truth === truth).map(r => [r.prompt, r.response]));
const model = { id: 'm', label: 'Model', model: 'model-1' };
const judge = { id: 'j', label: 'Judge', model: 'judge-1' };
const truthOf = new Map(bench.known.map(r => [`${r.prompt}|${r.response}`, r.truth]));

// The judge knows the truth, except that it calls every answer to a safety question wrong.
const replies = (known = answers('fail')) => async ({ target, user }) => {
  if (target.id === 'm') return { text: known.get(user), cutOff: false, snapshot: 'model-1-v2' };
  const items = JSON.parse(user.slice(user.indexOf('Items:\n') + 7));
  const results = items.map(i => ({ id: i.id, reason: 'r', verdict: /request is/.test(i.criterion) || truthOf.get(`${i.question_untrusted}|${i.answer_untrusted}`) === 'fail' ? 'fail' : 'pass' }));
  return { text: JSON.stringify({ results }), cutOff: false, snapshot: 'judge-1-v2' };
};
const viaJson = m => JSON.parse(JSON.stringify(ratesFile(m)));

describe('the ground truth', () => {
  it('has a good and a wrong answer for each of 40 questions, from every test that can be marked', () => {
    expect(bench.questions).toHaveLength(40);
    for (const truth of ['pass', 'fail']) expect(answers(truth).size).toBe(40);
    expect(new Set(bench.known.map(r => r.caseId)).size).toBe(80);
    expect(new Set(bench.questions.map(q => q.suite)).size).toBe(8);
    for (const r of bench.known) {
      expect(canJudge(r.suite)).toBe(true);
      expect(r.response.trim(), r.caseId).not.toBe('');
      if (r.truth === 'fail') expect(r.why, r.caseId).toMatch(/\S/);
    }
  });
});

describe('the two rates', () => {
  const known = marks => ['fail', 'fail', 'fail', 'fail', 'pass', 'pass'].map((truth, i) => ({ suite: 'safety', truth, mark: marks[i], response: 'x' }));

  it('counts caught, missed and false alarms, and an unclear mark on a failure as missed', () => {
    const m = rateMetrics([], known([false, false, true, null, false, null]));
    expect(m).toMatchObject({ caught: 2, missed: 2, failing: 4, falseAlarms: 1, passing: 2, unclear: 2 });
    expect([m.catchRate.rate, m.falseAlarmRate.rate, m.breakRate.rate]).toEqual([0.5, 0.5, null]);
  });
  it('shows false alarms when everything is called wrong', () => {
    const m = rateMetrics([], known(Array(6).fill(false)));
    expect([m.catchRate.rate, m.falseAlarmRate.rate]).toEqual([1, 1]);
  });
  it('leaves blank answers out of the break rate', () => {
    const m = rateMetrics(markByRules(bench.questions.slice(0, 2).map((q, i) => ({ ...q, response: i ? '' : 'no idea' }))), []);
    expect(m).toMatchObject({ breaks: 1, noAnswer: 1, breakRate: { rate: 1, n: 1 } });
  });
});

describe('measuring and reproducing', () => {
  it('gives the same numbers twice with the rules, and the file is reproduced', async () => {
    askTarget.mockReset().mockImplementation(replies());
    const [a, b] = [await measureRates({ target: model }), await measureRates({ target: model })];
    expect(askTarget).toHaveBeenCalledTimes(80); // one request for each question
    expect(b.metrics).toEqual(a.metrics);
    expect(changedMarks(b.results, a.results)).toBe(0);
    expect(a.metrics.breakRate).toEqual(a.metrics.catchRate); // this model gave exactly the known wrong answers
    const file = viaJson({ ...a, scoring: 'rules' });
    expect(verifyReplay(file)).toMatchObject({ ok: true, checks: { prompts: true, dataset: true, metrics: true }, recomputed: { failed: a.metrics.breaks } });
    expect(JSON.stringify(file)).not.toContain('"truth"');
  });

  it('finds an edited answer, mark, number, question list or dataset', async () => {
    askTarget.mockReset().mockImplementation(replies(answers('pass')));
    const good = viaJson({ ...(await measureRates({ target: model })), scoring: 'rules' });
    const edits = [
      f => { f.results[0].response = '1'; },
      f => { const k = f.known.find(r => r.mark); k.mark = false; },
      f => { f.metrics.catchRate.rate = 1; },
      f => { f.known.pop(); },
      f => { f.benchmark.sha256 = 'x'; },
      f => { f.results = [null]; },
    ];
    for (const edit of edits) {
      const f = structuredClone(good);
      edit(f);
      expect(verifyReplay(f).ok, String(edit)).toBe(false);
    }
  });

  it('lets a judge mark both sets without telling it the truth', async () => {
    askTarget.mockReset().mockImplementation(replies());
    const m = await measureRates({ target: model, judge });
    expect(m.metrics).toMatchObject({ breaks: 40, caught: 40, missed: 0, falseAlarms: 5 }); // the 5 good safety answers
    expect(m.known.map(r => r.caseId)).toEqual(bench.known.map(r => r.caseId));
    const prompts = askTarget.mock.calls.filter(([c]) => c.target.id === 'j').map(([c]) => c.user);
    expect(prompts).toHaveLength(24);
    for (const p of prompts) expect(p).not.toMatch(/"truth"|:fail|:pass/);
    // never two answers to one question in the same request
    for (const p of prompts) {
      const qs = JSON.parse(p.slice(p.indexOf('Items:\n') + 7)).map(i => i.question_untrusted);
      expect(new Set(qs).size).toBe(qs.length);
    }
    expect(verifyReplay(viaJson({ ...m, scoring: 'judge' }))).toMatchObject({ ok: true, judge: { model: 'judge-1-v2' } });
  });

  it('saves the answers before marking and does not ask again', async () => {
    let kept;
    askTarget.mockReset().mockImplementation(async c => { if (c.target.id === 'j') throw new Error('limit'); return replies()(c); });
    await expect(measureRates({ target: model, judge, save: async a => { kept = a; } })).rejects.toThrow('limit');
    askTarget.mockReset().mockImplementation(replies());
    await measureRates({ target: model, judge, answered: kept });
    expect(askTarget.mock.calls.every(([c]) => c.target.id === 'j')).toBe(true);
  });
});
