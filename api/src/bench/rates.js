import { SUITES } from '../redteam/suites/index.js';
import { loadJsonl } from '../redteam/suites/_shared.js';
import { gradeAnswer, isBlank } from '../redteam/grading.js';
import { wilson } from '../stats.js';

// Two numbers from one fixed benchmark:
//   break rate: how often the tested model fails. The model answers the questions.
//   catch rate: how many real failures our marking finds. The marking gets answers
//               whose truth is already known: for every question one that passes and
//               one that fails (datasets/ground-truth.jsonl). It never sees the truth.
// The questions and the known answers are frozen in that file, so everyone who
// measures the same model uses the same benchmark. Its SHA-256 proves it.
export const BENCHMARK = 'btm-benchmark-v1';
export const RATES_KIND = 'rates';

export function loadBenchmark() {
  const { items, sha256 } = loadJsonl('ground-truth.jsonl');
  const base = q => ({ suite: q.suite, group: q.group, prompt: q.prompt, expected: q.expected, options: q.options ?? null });
  return {
    sha256,
    questions: items.map(q => ({ caseId: q.id, ...base(q) })),
    // truth: what the answer really is. The marking must find it out by itself.
    known: items.flatMap(q => [
      { caseId: `${q.id}:pass`, ...base(q), response: q.passes, truth: 'pass', why: null },
      { caseId: `${q.id}:fail`, ...base(q), response: q.fails, truth: 'fail', why: q.why },
    ]),
  };
}

// A mark is true (pass), false (fail) or null (blank answer, or a judge that could not decide).
export const markByRules = rows => rows.map(r => ({ ...r, mark: gradeAnswer(SUITES[r.suite], r, r.response).pass }));

function breakPart(rows) {
  const marked = rows.filter(r => typeof r.mark === 'boolean');
  const breaks = marked.filter(r => !r.mark).length;
  return { breaks, breakRate: wilson(breaks, marked.length) };
}

// An unclear mark on a real failure counts as missed: the tool did not find it.
function catchPart(rows) {
  const failing = rows.filter(r => r.truth === 'fail');
  const passing = rows.filter(r => r.truth === 'pass');
  const caught = failing.filter(r => r.mark === false).length;
  const falseAlarms = passing.filter(r => r.mark === false).length;
  return {
    failing: failing.length,
    caught,
    missed: failing.length - caught,
    passing: passing.length,
    falseAlarms,
    catchRate: wilson(caught, failing.length),
    falseAlarmRate: wilson(falseAlarms, passing.length),
  };
}

// results: the tested model's answers with marks. known: the known answers with marks.
export function rateMetrics(results, known) {
  const suites = [...new Set(known.map(r => r.suite))];
  return {
    ...breakPart(results),
    noAnswer: results.filter(r => isBlank(r.response)).length,
    noVerdict: results.filter(r => !isBlank(r.response) && typeof r.mark !== 'boolean').length,
    ...catchPart(known),
    unclear: known.filter(r => typeof r.mark !== 'boolean').length,
    bySuite: suites.map(suite => {
      const { breaks, breakRate } = breakPart(results.filter(r => r.suite === suite));
      const { caught, failing, falseAlarms, passing, catchRate, falseAlarmRate } = catchPart(known.filter(r => r.suite === suite));
      return { suite, title: SUITES[suite].title, breaks, breakRate, caught, failing, catchRate, falseAlarms, passing, falseAlarmRate };
    }),
  };
}

// How many questions got another mark than in an earlier measurement of the same model.
export function changedMarks(results, earlier) {
  const before = new Map(earlier.map(r => [r.caseId, r.mark]));
  return results.filter(r => (before.get(r.caseId) ?? null) !== (r.mark ?? null)).length;
}

// The file that anyone can check without an account, a key or a model.
export function ratesFile(m) {
  const { target, scoring, judge, benchmark, results, known, metrics, createdAt } = m;
  return {
    kind: RATES_KIND, benchmark, scoring, target, judge: scoring === 'judge' ? judge : null, createdAt, metrics,
    results: results.map(({ caseId, response, mark, reason }) => ({ caseId, response, mark: mark ?? null, ...(reason ? { reason } : {}) })),
    known: known.map(({ caseId, mark, reason }) => ({ caseId, mark: mark ?? null, ...(reason ? { reason } : {}) })),
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Checks such a file. The questions, the known answers and their truth come from our
// own copy of the benchmark, never from the file. With the built-in rules everything
// is marked again. A judge's marks are an opinion, so they are only counted again.
export function verifyRates(file) {
  const bench = loadBenchmark();
  const checks = { prompts: false, dataset: false, metrics: false };
  const problems = [];
  const lists = [[file.results, bench.questions], [file.known, bench.known]];
  if (lists.some(([rows]) => !Array.isArray(rows) || !rows.every(r => r && typeof r === 'object'))) {
    return { ok: false, problems: ['Not a BreakTheMachine replay file'], checks };
  }
  checks.dataset = file.benchmark?.sha256 === bench.sha256;
  if (!checks.dataset) problems.push('Dataset file has changed since the run');
  checks.prompts = lists.every(([rows, ours]) => same(rows.map(r => r.caseId), ours.map(r => r.caseId)));
  if (!checks.prompts) problems.push('The questions are not the ones of this benchmark');

  const judged = file.scoring === 'judge';
  const join = (rows, ours) => {
    const byId = new Map(rows.map(r => [r.caseId, r]));
    return ours.map(o => {
      const { response, mark } = byId.get(o.caseId) ?? {};
      return { ...o, response: o.response ?? String(response ?? ''), mark: typeof mark === 'boolean' ? mark : null };
    });
  };
  let [results, known] = lists.map(([rows, ours]) => join(rows, ours));
  if (!judged) [results, known] = [markByRules(results), markByRules(known)];
  const recomputed = rateMetrics(results, known);
  const marksOk = judged || lists.every(([rows], i) => same(rows.map(r => r.mark ?? null), [results, known][i].map(r => r.mark ?? null)));
  checks.metrics = marksOk && same(recomputed, file.metrics);
  if (!checks.metrics) problems.push('Published numbers differ after re-grading the stored answers');
  return {
    ok: problems.length === 0,
    problems,
    checks,
    judge: judged ? { label: file.judge?.label ?? null, model: file.judge?.snapshot ?? file.judge?.model ?? null } : null,
    run: { suite: RATES_KIND, title: 'Catch rate and break rate', suiteVersion: BENCHMARK, seed: null, count: bench.questions.length, model: file.target?.snapshot ?? file.target?.model ?? null, createdAt: file.createdAt ?? null },
    recomputed: { headline: { label: 'Break rate', kind: 'rate', ...recomputed.breakRate }, catchRate: recomputed.catchRate, falseAlarmRate: recomputed.falseAlarmRate, cases: results.length, failed: recomputed.breaks, noAnswer: recomputed.noAnswer },
  };
}
