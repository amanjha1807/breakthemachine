import { SUITES } from './suites/index.js';
import { verifyCatch } from './catchRate.js';
import { judgeMetrics } from './judge.js';
import { CUSTOM, judgeHeadline, suiteTitle, usesRules } from './scoring.js';
import { GRADING_VERSION, gradeAnswer, isBlank, runMetrics } from './grading.js';

// Re-checks one exported red-team run without calling any model.
// Used by scripts/reproduce.js and by POST /api/v1/replay/verify.
export function verifyReplay(run) {
  const problems = [];
  const checks = { prompts: false, dataset: false, metrics: false };
  if (!run || typeof run !== 'object' || !Array.isArray(run.results)) {
    return { ok: false, problems: ['Not a BreakTheMachine replay file'], checks };
  }
  if (run.suite === CUSTOM) return verifyCustom(run);
  const suite = SUITES[run.suite];
  if (!suite) return { ok: false, problems: [`Unknown test suite "${run.suite}"`], checks };
  if (run.suiteVersion !== suite.version) problems.push(`Suite version ${run.suiteVersion} does not match current ${suite.version}`);

  // Files from before blanks were left out are checked the way they were graded.
  const current = run.grading === GRADING_VERSION;
  const grade = current ? (c, a) => gradeAnswer(suite, c, a) : suite.grade;
  const metricsOf = current ? rs => runMetrics(suite, rs) : suite.metrics;

  const byRules = usesRules(run);
  let regraded = [];
  try {
    const { cases, datasetSha256 } = suite.build({ seed: run.seed, count: run.count });
    checks.dataset = (datasetSha256 ?? null) === (run.datasetSha256 ?? null);
    if (!checks.dataset) problems.push('Dataset file has changed since the run');
    if (cases.length !== run.results.length) problems.push(`Expected ${cases.length} cases, found ${run.results.length}`);

    const byId = new Map(cases.map(c => [c.caseId, c]));
    let promptsOk = cases.length === run.results.length;
    regraded = run.results.map(r => {
      const c = byId.get(r?.caseId);
      if (!c || c.prompt !== r.prompt) {
        promptsOk = false;
        if (problems.length < 8) problems.push(`Question differs for case ${r?.caseId ?? '?'}`);
      }
      // Grade against the regenerated case, so the stored answer key is checked too.
      if (!byRules) return { ...r, ...(c ?? {}) };
      return { ...r, ...grade({ ...r, ...(c ?? {}) }, String(r?.response ?? '')) };
    });
    checks.prompts = promptsOk;

    const recomputed = byRules ? metricsOf(regraded) : null;
    checks.metrics = byRules ? JSON.stringify(recomputed) === JSON.stringify(run.metrics) : Boolean(run.judgeMetrics);
    const judged = run.judgeMetrics ? recountJudge(run, regraded, byRules) : null;
    if (judged && !judged.ok) checks.metrics = false;
    if (!checks.metrics) problems.push('Published numbers differ after re-grading the stored answers');
    const caught = run.catchRate ? verifyCatch({ ...run, results: cases }) : null; // files from before the catch rate have none
    if (caught) checks.catchRate = caught.ok;
    if (caught && !caught.ok) problems.push('The catch rate differs after marking the known answers again');
    const headline = byRules ? suite.headline?.(recomputed) ?? null : judged?.headline ?? null;
    return {
      ok: problems.length === 0,
      problems,
      checks,
      judge: judged ? judgeInfo(run) : null,
      run: { suite: run.suite, title: suite.title, suiteVersion: run.suiteVersion, seed: run.seed, count: run.count, model: run.target?.snapshot ?? run.target?.model ?? null, createdAt: run.createdAt ?? null },
      recomputed: { headline, catch: caught?.rules ?? caught?.judge ?? null, cases: regraded.length, failed: byRules ? regraded.filter(r => r.pass === false).length : judged?.metrics.breaks ?? 0, noAnswer: regraded.filter(r => isBlank(r.response)).length },
    };
  } catch (err) {
    return { ok: false, problems: [`Could not re-grade the file: ${err.message}`], checks };
  }
}

// A judge's marks are the opinion of a model, so they cannot be computed again
// offline. What can be checked is that the published numbers count those marks.
function recountJudge(run, results, compare) {
  const metrics = judgeMetrics(results, { compare });
  return { metrics, ok: sameJson(metrics, run.judgeMetrics), headline: judgeHeadline({ judgeMetrics: metrics }) };
}
const judgeInfo = run => ({ label: run.judge?.label ?? null, model: run.judge?.snapshot ?? run.judge?.model ?? null });
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Questions a user wrote have no seed or dataset to rebuild them from.
function verifyCustom(run) {
  if (!run.results.every(r => r && typeof r === 'object')) return { ok: false, problems: ['Not a BreakTheMachine replay file'], checks: {} };
  const { metrics, ok, headline } = recountJudge(run, run.results, false);
  return {
    ok,
    problems: ok ? [] : ['Published numbers differ after counting the stored marks again'],
    checks: { prompts: null, dataset: null, metrics: ok },
    judge: judgeInfo(run),
    run: { suite: run.suite, title: suiteTitle(run.suite), suiteVersion: null, seed: null, count: run.count, model: run.target?.snapshot ?? run.target?.model ?? null, createdAt: run.createdAt ?? null },
    recomputed: { headline, cases: run.results.length, failed: metrics.breaks, noAnswer: metrics.noAnswer },
  };
}
