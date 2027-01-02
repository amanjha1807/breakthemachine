import { Run } from '../models/Run.js';
import { SUITES } from './suites/index.js';
import { askTarget } from '../services/llm.js';
import { findJudge, findTarget } from '../services/targets.js';
import { mapLimit } from '../util/mapLimit.js';
import { GRADING_VERSION, gradeAnswer, isBlank, runMetrics } from './grading.js';
import { JUDGE_VERSION, judgeAnswers, judgeMetrics } from './judge.js';
import { hasCatchRate, measureCatch, rowsForJudge, rulesCatch } from './catchRate.js';
import { CUSTOM, usesJudge, usesRules } from './scoring.js';

// Reasoning models think before they answer, and the thinking counts towards the
// output limit. If an answer is cut off, it is asked for once more with more room.
// The larger limit stays below 8,000 tokens a minute, a common free-plan limit
// that a single request may not exceed.
const FIRST_LIMIT = 2000;
const LARGE_LIMIT = 6000;

// Returns ask(prompt) for one run. Once a case has needed the larger limit, later
// cases start with it, so they do not use up two requests each.
export function makeAsker(target, call = askTarget) {
  let limit = FIRST_LIMIT;
  return async function ask(prompt) {
    const maxTokens = limit;
    const first = await call({ target, user: prompt, maxTokens });
    if (!first.cutOff || maxTokens === LARGE_LIMIT) return first;
    try {
      const second = await call({ target, user: prompt, maxTokens: LARGE_LIMIT });
      limit = LARGE_LIMIT;
      return second;
    } catch (err) {
      // The provider or model does not allow that much output: keep what we have.
      if (err.status === 400 || err.status === 413) return first;
      throw err;
    }
  };
}

const unavailable = (id, label, what) =>
  Object.assign(new Error(`${what} "${id}" is no longer available`), {
    userMessage: `"${label ?? id}" is no longer connected, so this run could not ${what === 'Judge model' ? 'be marked' : 'start'}.`,
    permanent: true,
  });

function judgeProblem(err, judge) {
  const reason = (err.userMessage ?? 'A temporary error occurred.').replace('the tested model', 'the judge model').replace('The tested model', 'The judge model');
  err.userMessage = `The answers are saved, but the judge "${judge.label}" could not mark them. ${reason}`;
  return err;
}

// Asks only while the run still exists, so a run that the user deleted stops using up requests.
const stillWanted = (run, ask) => async prompt => {
  if (!(await Run.exists({ _id: run._id }))) throw Object.assign(new Error('The run was deleted'), { permanent: true });
  return ask(prompt);
};

// Sends every case to the target model, 4 at a time.
async function askAll(run, cases) {
  const target = await findTarget(run.targetId, run.userId);
  if (!target) throw unavailable(run.targetId, run.target?.label, 'Target model');
  const ask = stillWanted(run, makeAsker(target));
  let snapshot = null;
  const results = await mapLimit(cases, 4, async c => {
    const answer = await ask(c.prompt);
    snapshot ??= answer.snapshot;
    return { ...c, response: answer.text, reason: isBlank(answer.text) && answer.cutOff ? 'cut_off' : undefined };
  });

  if (results.length && results.every(r => isBlank(r.response))) {
    const err = new Error(`No answers from ${target.model}`);
    const cutOff = results.some(r => r.reason === 'cut_off');
    err.userMessage = `"${target.model}" gave a blank answer to all ${results.length} questions, so there is nothing to grade. ` +
      (cutOff ? 'It used its whole output limit on thinking. Try a different model.' : 'Try again, or try a different model.');
    err.permanent = true; // asking again would only use up more requests
    throw err;
  }
  return { results, target: { id: target.id, label: target.label, model: target.model, snapshot } };
}

// The same judge marked the same known answers before: use those marks again.
async function earlierMarks(run, judge) {
  const same = { userId: run.userId, status: 'completed', suite: run.suite, seed: run.seed, 'judge.id': judge.id, 'judge.model': judge.model, 'judge.version': JUDGE_VERSION, replyLang: run.replyLang, 'known.0': { $exists: true } };
  const ids = rowsForJudge(run).map(r => r.caseId);
  const old = await Run.findOne({ ...same, 'catchRate.sha256': rulesCatch(run).sha256 }).sort({ createdAt: -1 }).select('known').lean();
  return old && JSON.stringify(old.known.map(k => k.caseId)) === JSON.stringify(ids) ? old.known : null;
}

// Asks the questions, unless this run already has the answers, then marks them
// with the suite's deterministic oracle, a judge model or both, and stores
// everything for replay.
export async function processRun(doc) {
  const run = doc.toObject();
  const custom = run.suite === CUSTOM;
  const suite = SUITES[run.suite];
  if (!suite && !custom) throw new Error(`Unknown suite ${run.suite}`);
  const save = set => Run.updateOne({ _id: run._id, status: 'processing' }, { $set: set });

  // Checked first, so no question is asked when nobody can mark the answers.
  const judge = usesJudge(run) ? await findJudge(run.judge?.id, run.userId) : null;
  if (usesJudge(run) && !judge) throw unavailable(run.judge?.id, run.judge?.label, 'Judge model');

  let results = run.results;
  if (!run.answered) {
    const built = custom ? { cases: run.results, datasetSha256: null } : suite.build({ seed: run.seed, count: run.count });
    const asked = await askAll(run, built.cases);
    results = asked.results;
    if (judge) {
      await save({ results, answered: true, target: asked.target, suiteVersion: suite?.version ?? null, datasetSha256: built.datasetSha256 });
    }
    Object.assign(run, { target: asked.target, suiteVersion: suite?.version ?? null, datasetSha256: built.datasetSha256 });
  }

  const byRules = usesRules(run) && !custom;
  if (byRules) {
    results = results.map(r => ({ ...r, ...gradeAnswer(suite, r, r.response), ...(r.reason === 'cut_off' ? { reason: 'cut_off' } : {}) }));
  }
  let judged = {};
  if (judge) {
    const marked = await judgeAnswers(run.suite, results, stillWanted(run, makeAsker(judge)), run.replyLang).catch(err => { throw judgeProblem(err, judge); });
    results = marked.results;
    judged = {
      judge: { id: judge.id, label: judge.label, model: judge.model, snapshot: marked.snapshot, version: JUDGE_VERSION },
      judgeMetrics: judgeMetrics(results, { compare: byRules }),
    };
  }

  // Last, so that a problem here never costs the result of the test.
  const caught = hasCatchRate(run)
    ? await measureCatch({ ...run, results }, judge ? { ask: stillWanted(run, makeAsker(judge)), earlier: await earlierMarks({ ...run, results }, judge) } : {})
    : { catchRate: null };

  await save({
    status: 'completed',
    answered: true,
    suiteVersion: run.suiteVersion,
    datasetSha256: run.datasetSha256,
    target: run.target,
    results,
    metrics: byRules ? runMetrics(suite, results) : null,
    grading: GRADING_VERSION,
    error: null,
    ...judged,
    ...caught,
  });
}
