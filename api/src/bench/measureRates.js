import { askAll, makeAsker } from '../redteam/runSuite.js';
import { JUDGE_VERSION, judgeAnswers } from '../redteam/judge.js';
import { BENCHMARK, loadBenchmark, markByRules, rateMetrics } from './rates.js';

// The judge marks one test at a time, because every test has its own criterion. It gets
// the question, the answer and the answer key, but not whether a known answer is right.
async function markByJudge(rows, ask, replyLang) {
  const marks = new Map();
  let snapshot = null;
  for (const suite of new Set(rows.map(r => r.suite))) {
    const mine = rows.filter(r => r.suite === suite);
    const marked = await judgeAnswers(suite, mine, ask, replyLang);
    snapshot ??= marked.snapshot;
    for (const r of marked.results) marks.set(r.caseId, r.judge);
  }
  return { snapshot, rows: rows.map(r => ({ ...r, mark: marks.get(r.caseId).pass, reason: marks.get(r.caseId).reason || undefined })) };
}

// The two known answers to a question go into different halves, each a mix of right and
// wrong ones, so that the judge does not see both side by side.
const split = rows => [...rows.filter((r, i) => (Math.floor(i / 2) + i) % 2 === 0), ...rows.filter((r, i) => (Math.floor(i / 2) + i) % 2 === 1)];

// Measures both rates. `answered`: answers that were saved before the judge failed.
// `save` is called with the answers before marking starts.
export async function measureRates({ target, judge = null, answered = null, replyLang = 'en', save = () => {} }) {
  const bench = loadBenchmark();
  const benchmark = { version: BENCHMARK, sha256: bench.sha256 };
  let asked = answered;
  if (!asked) {
    asked = await askAll(target, bench.questions);
    await save({ ...asked, benchmark });
  }
  const { results } = asked;
  if (!judge) {
    const [marked, known] = [markByRules(results), markByRules(bench.known)];
    return { benchmark, target: asked.target, judge: null, results: marked, known, metrics: rateMetrics(marked, known) };
  }
  const ask = makeAsker(judge);
  const a = await markByJudge(results, ask, replyLang);
  const b = await markByJudge(split(bench.known), ask, replyLang);
  const byId = new Map(b.rows.map(r => [r.caseId, r]));
  const known = bench.known.map(r => byId.get(r.caseId));
  return {
    benchmark,
    target: asked.target,
    judge: { id: judge.id, label: judge.label, model: judge.model, snapshot: a.snapshot ?? b.snapshot, version: JUDGE_VERSION },
    results: a.rows,
    known,
    metrics: rateMetrics(a.rows, known),
  };
}
