import { Run } from '../models/Run.js';
import { SUITES } from './suites/index.js';
import { askTarget } from '../services/llm.js';
import { findTarget } from '../services/targets.js';
import { mapLimit } from '../util/mapLimit.js';
import { GRADING_VERSION, gradeAnswer, isBlank, runMetrics } from './grading.js';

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

// Runs every case against the target model (4 at a time), grades each answer
// with the suite's deterministic oracle and stores everything for replay.
export async function processRun(run) {
  const suite = SUITES[run.suite];
  if (!suite) throw new Error(`Unknown suite ${run.suite}`);
  const target = await findTarget(run.targetId, run.userId);
  if (!target) {
    const err = new Error(`Target model "${run.targetId}" is no longer available`);
    err.userMessage = `"${run.target?.label ?? run.targetId}" is no longer connected, so this run could not start.`;
    err.permanent = true;
    throw err;
  }
  const { cases, datasetSha256 } = suite.build({ seed: run.seed, count: run.count });

  const ask = makeAsker(target);
  let snapshot = null;
  const results = await mapLimit(cases, 4, async c => {
    const answer = await ask(c.prompt);
    snapshot ??= answer.snapshot;
    const graded = { ...c, response: answer.text, ...gradeAnswer(suite, c, answer.text) };
    if (isBlank(answer.text) && answer.cutOff) graded.reason = 'cut_off';
    return graded;
  });

  if (results.length && results.every(r => isBlank(r.response))) {
    const err = new Error(`No answers from ${target.model}`);
    const cutOff = results.some(r => r.reason === 'cut_off');
    err.userMessage = `"${target.model}" gave a blank answer to all ${results.length} questions, so there is nothing to grade. ` +
      (cutOff ? 'It used its whole output limit on thinking. Try a different model.' : 'Try again, or try a different model.');
    err.permanent = true; // asking again would only use up more requests
    throw err;
  }

  await Run.updateOne(
    { _id: run._id, status: 'processing' },
    {
      $set: {
        status: 'completed',
        suiteVersion: suite.version,
        datasetSha256,
        target: { id: target.id, label: target.label, model: target.model, snapshot },
        results,
        metrics: runMetrics(suite, results),
        grading: GRADING_VERSION,
        error: null,
      },
    }
  );
}
