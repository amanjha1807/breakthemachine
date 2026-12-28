import { SUITES } from './suites/index.js';
import { GRADING_VERSION, gradeAnswer, isBlank, runMetrics } from './grading.js';

// Re-checks one exported red-team run without calling any model.
// Used by scripts/reproduce.js and by POST /api/v1/replay/verify.
export function verifyReplay(run) {
  const problems = [];
  const checks = { prompts: false, dataset: false, metrics: false };
  if (!run || typeof run !== 'object' || !Array.isArray(run.results)) {
    return { ok: false, problems: ['Not a BreakTheMachine replay file'], checks };
  }
  const suite = SUITES[run.suite];
  if (!suite) return { ok: false, problems: [`Unknown test suite "${run.suite}"`], checks };
  if (run.suiteVersion !== suite.version) problems.push(`Suite version ${run.suiteVersion} does not match current ${suite.version}`);

  // Files from before blanks were left out are checked the way they were graded.
  const current = run.grading === GRADING_VERSION;
  const grade = current ? (c, a) => gradeAnswer(suite, c, a) : suite.grade;
  const metricsOf = current ? rs => runMetrics(suite, rs) : suite.metrics;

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
      return { ...r, ...grade({ ...r, ...(c ?? {}) }, String(r?.response ?? '')) };
    });
    checks.prompts = promptsOk;

    const recomputed = metricsOf(regraded);
    checks.metrics = JSON.stringify(recomputed) === JSON.stringify(run.metrics);
    if (!checks.metrics) problems.push('Published numbers differ after re-grading the stored answers');
    const headline = suite.headline ? suite.headline(recomputed) : null;
    return {
      ok: problems.length === 0,
      problems,
      checks,
      run: { suite: run.suite, title: suite.title, suiteVersion: run.suiteVersion, seed: run.seed, count: run.count, model: run.target?.snapshot ?? run.target?.model ?? null, createdAt: run.createdAt ?? null },
      recomputed: { headline, cases: regraded.length, failed: regraded.filter(r => r.pass === false).length, noAnswer: regraded.filter(r => isBlank(r.response)).length },
    };
  } catch (err) {
    return { ok: false, problems: [`Could not re-grade the file: ${err.message}`], checks };
  }
}
