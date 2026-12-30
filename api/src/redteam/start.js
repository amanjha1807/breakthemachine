import { Run } from '../models/Run.js';
import { config } from '../config.js';
import { listJudges, listTargets } from '../services/targets.js';
import { canJudge } from './judge.js';
import { suiteTitle } from './scoring.js';

// Starting a run, shared by the red-team lab's routes and the AI guide, so the
// guide can start only what the lab itself would allow.
const fail = (status, message) => Object.assign(new Error(message), { status });

// How many more runs this user may start in the current 24 hours.
export async function runsLeft(userId) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const used = await Run.countDocuments({ userId, createdAt: { $gte: since } });
  return Math.max(0, config.DAILY_RUNS_PER_USER - used);
}
export async function checkQuota(userId, adding) {
  if ((await runsLeft(userId)) < adding) throw fail(429, 'Daily limit reached. Try again later.');
}

// Users can test the operator's models and the ones they connected themselves,
// never another user's. The name is stored now, so a run shows it from the start.
export async function chosenTargets(ids, userId) {
  const all = await listTargets(userId);
  const chosen = ids.map(id => all.find(t => t.id === id));
  const unknown = ids.filter((id, i) => !chosen[i]);
  if (unknown.length) {
    throw fail(400, all.length ? `Unknown target model(s): ${unknown.join(', ')}` : 'There is no model to test yet. Connect your own LLM first.');
  }
  return chosen;
}

export async function chosenJudge(id, userId) {
  const judge = (await listJudges(userId)).find(j => j.id === id);
  if (!judge) throw fail(400, 'Unknown judge model. Choose one from the list.');
  return { id: judge.id, label: judge.label, model: judge.model };
}

// The part of a new run that says who marks it.
export async function scoringOf({ suite, scoring, judgeId }, userId) {
  if (scoring === 'rules') return { scoring };
  if (!canJudge(suite)) throw fail(400, `"${suiteTitle(suite)}" compares pairs of answers with a statistical test, so it has no AI judge.`);
  return { scoring, judge: await chosenJudge(judgeId, userId) };
}

export const newRun = (userId, fields, t) => ({ userId, ...fields, targetId: t.id, target: { id: t.id, label: t.label, model: t.model } });

// Starts one run for each job and model. All are checked before the first starts.
// jobs: [{ suite, seed, count, scoring, judgeId, replyLang }]. Returns the new runs' ids.
export async function startRuns(userId, jobs, targetIds) {
  const targets = await chosenTargets([...new Set(targetIds)], userId);
  const docs = [];
  for (const { suite, seed, count, scoring, judgeId, replyLang } of jobs) {
    const marking = await scoringOf({ suite, scoring, judgeId }, userId);
    docs.push(...targets.map(t => newRun(userId, { suite, seed, count, replyLang, ...marking }, t)));
  }
  await checkQuota(userId, docs.length);
  return (await Run.insertMany(docs)).map(r => r.id);
}
