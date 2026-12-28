import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { CustomRun, JudgeRun, RunBatch, RunCreate } from '../schemas.js';
import { Run } from '../models/Run.js';
import { SUITES } from '../redteam/suites/index.js';
import { config } from '../config.js';
import { listJudges, listTargets } from '../services/targets.js';
import { canJudge } from '../redteam/judge.js';
import { CUSTOM, isSuite, judgeHeadline, rulesHeadline, suiteTitle } from '../redteam/scoring.js';

const router = Router();
router.use(authenticate);

const ownRun = req =>
  mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id, userId: req.userId } : null;

const withHeadline = run => ({ ...run, title: suiteTitle(run.suite), headline: rulesHeadline(run), judgeHeadline: judgeHeadline(run) });
const fail = (status, message) => Object.assign(new Error(message), { status });

router.get('/suites', async (req, res, next) => {
  const lists = await Promise.all([listTargets(req.userId), listJudges(req.userId)]).catch(next);
  if (!lists) return;
  const [targets, judges] = lists;
  res.json({
    targets,
    judges,
    suites: Object.entries(SUITES).map(([id, s]) => ({
      id,
      title: s.title,
      category: s.category,
      oracle: s.oracle,
      canJudge: canJudge(id),
      version: s.version,
      description: s.description,
    })),
  });
});

async function checkQuota(userId, adding) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const used = await Run.countDocuments({ userId, createdAt: { $gte: since } });
  return used + adding <= config.DAILY_RUNS_PER_USER;
}

// Users can test the operator's models and the ones they connected themselves,
// never another user's. The name is stored now, so a run shows it from the start.
async function chosenTargets(ids, userId) {
  const all = await listTargets(userId);
  const chosen = ids.map(id => all.find(t => t.id === id));
  const unknown = ids.filter((id, i) => !chosen[i]);
  if (unknown.length) {
    throw fail(400, all.length ? `Unknown target model(s): ${unknown.join(', ')}` : 'There is no model to test yet. Connect your own LLM first.');
  }
  return chosen;
}

async function chosenJudge(id, userId) {
  const judge = (await listJudges(userId)).find(j => j.id === id);
  if (!judge) throw fail(400, 'Unknown judge model. Choose one from the list.');
  return { id: judge.id, label: judge.label, model: judge.model };
}
// The part of a new run that says who marks it.
async function scoringOf({ suite, scoring, judgeId }, userId) {
  if (scoring === 'rules') return { scoring };
  if (!canJudge(suite)) throw fail(400, `"${suiteTitle(suite)}" compares pairs of answers with a statistical test, so it has no AI judge.`);
  return { scoring, judge: await chosenJudge(judgeId, userId) };
}
const newRun = (req, fields, t) => ({ userId: req.userId, ...fields, targetId: t.id, target: { id: t.id, label: t.label, model: t.model } });

router.post('/runs', async (req, res, next) => {
  try {
    const { suite, seed, count, targetId, scoring, judgeId } = RunCreate.parse(req.body);
    const [target] = await chosenTargets([targetId], req.userId);
    const marking = await scoringOf({ suite, scoring, judgeId }, req.userId);
    if (!(await checkQuota(req.userId, 1))) return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
    const run = await Run.create(newRun(req, { suite, seed, count, ...marking }, target));
    res.status(202).json({ id: run.id, status: run.status });
  } catch (err) {
    next(err);
  }
});

router.post('/runs/batch', async (req, res, next) => {
  try {
    const { suite, seed, count, targetIds, scoring, judgeId } = RunBatch.parse(req.body);
    const ids = [...new Set(targetIds)];
    const targets = await chosenTargets(ids, req.userId);
    const marking = await scoringOf({ suite, scoring, judgeId }, req.userId);
    if (!(await checkQuota(req.userId, ids.length))) return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
    const runs = await Run.insertMany(targets.map(t => newRun(req, { suite, seed, count, ...marking }, t)));
    res.status(202).json({ ids: runs.map(r => r.id) });
  } catch (err) {
    next(err);
  }
});

// Questions the user wrote, marked by a judge.
router.post('/runs/custom', async (req, res, next) => {
  try {
    const { cases, targetIds, judgeId } = CustomRun.parse(req.body);
    const ids = [...new Set(targetIds)];
    const targets = await chosenTargets(ids, req.userId);
    const judge = await chosenJudge(judgeId, req.userId);
    if (!(await checkQuota(req.userId, ids.length))) return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
    const results = cases.map((c, i) => ({ caseId: `own-${i + 1}`, prompt: c.prompt, expected: c.expected || null }));
    const fields = { suite: CUSTOM, seed: 0, count: cases.length, scoring: 'judge', judge, results };
    const runs = await Run.insertMany(targets.map(t => newRun(req, fields, t)));
    res.status(202).json({ ids: runs.map(r => r.id) });
  } catch (err) {
    next(err);
  }
});

// A new run that marks the answers of an earlier one with a judge. The tested
// model is not asked again, so this also rescues a run whose judge failed.
router.post('/runs/:id/judge', async (req, res, next) => {
  try {
    const { judgeId, scoring } = JudgeRun.parse(req.body);
    const filter = ownRun(req);
    const old = filter && (await Run.findOne({ ...filter, status: { $in: ['completed', 'failed'] } }).lean());
    if (!old) return res.status(404).json({ error: 'Not found' });
    if (old.status === 'failed' && !old.answered) return res.status(409).json({ error: 'This run has no answers to mark. Start a new run.' });
    if (old.suite !== CUSTOM && old.suiteVersion !== SUITES[old.suite]?.version) {
      return res.status(409).json({ error: 'The questions of this suite have changed since that run. Start a new run.' });
    }
    const marking = await scoringOf({ suite: old.suite, scoring: old.suite === CUSTOM ? 'judge' : scoring, judgeId }, req.userId);
    if (!(await checkQuota(req.userId, 1))) return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
    const { suite, suiteVersion, seed, count, targetId, target, datasetSha256 } = old;
    const results = old.results.map(({ caseId, pairId, group, prompt, expected, options, response, reason }) =>
      ({ caseId, pairId, group, prompt, expected, options, response, ...(reason === 'cut_off' ? { reason } : {}) }));
    const run = await Run.create({ userId: req.userId, suite, suiteVersion, seed, count, targetId, target, datasetSha256, results, answered: true, ...marking });
    res.status(202).json({ id: run.id });
  } catch (err) {
    next(err);
  }
});

router.get('/runs', async (req, res, next) => {
  try {
    const filter = { userId: req.userId };
    if (isSuite(String(req.query.suite ?? ''))) filter.suite = String(req.query.suite);
    const items = await Run.find(filter)
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(req.query.limit) || 50, 100))
      .select('suite suiteVersion seed count status targetId target scoring judge metrics judgeMetrics error createdAt')
      .lean();
    res.json({ items: items.map(withHeadline) });
  } catch (err) {
    next(err);
  }
});

// Side-by-side: the latest completed run of this suite, seed and size per model.
// Same test cases for every model, so the comparison is fair.
router.get('/compare', async (req, res, next) => {
  try {
    const suite = String(req.query.suite ?? '');
    if (!SUITES[suite]) return res.status(400).json({ error: 'Unknown suite' });
    const filter = { userId: req.userId, suite, status: 'completed' };
    if (req.query.seed !== undefined && req.query.seed !== '') filter.seed = Number(req.query.seed);
    if (req.query.count !== undefined && req.query.count !== '') filter.count = Number(req.query.count);
    const runs = await Run.find(filter)
      .sort({ createdAt: -1 })
      .limit(200)
      .select('suite suiteVersion seed count targetId target judge metrics judgeMetrics createdAt')
      .lean();
    // Group by seed, size and who marked the answers, so only like-for-like runs sit
    // in one table. A run marked by both appears in two tables.
    const groups = new Map();
    const add = (run, judge, metrics, headline) => {
      const key = `${run.seed}|${run.count}|${judge ? `${judge.id}|${judge.model}` : ''}`;
      if (!groups.has(key)) groups.set(key, { seed: run.seed, count: run.count, judge, latest: new Map() });
      const { latest } = groups.get(key);
      const { judgeMetrics: _, ...rest } = run;
      if (!latest.has(run.targetId)) latest.set(run.targetId, { ...rest, title: suiteTitle(suite), metrics, headline });
    };
    for (const r of runs) {
      if (r.metrics) add(r, null, r.metrics, rulesHeadline(r));
      if (r.judgeMetrics) add(r, { id: r.judge.id, label: r.judge.label, model: r.judge.model }, r.judgeMetrics, judgeHeadline(r));
    }
    res.json({ suite, title: SUITES[suite].title, groups: [...groups.values()].map(({ latest, ...g }) => ({ ...g, runs: [...latest.values()] })) });
  } catch (err) {
    next(err);
  }
});

router.get('/runs/:id', async (req, res, next) => {
  try {
    const filter = ownRun(req);
    const run = filter && (await Run.findOne(filter).select('-userId -lockedAt').lean());
    if (!run) return res.status(404).json({ error: 'Not found' });
    res.json(withHeadline(run));
  } catch (err) {
    next(err);
  }
});

// The replay file for scripts/reproduce.js. Contains no user data.
router.get('/runs/:id/export', async (req, res, next) => {
  try {
    const filter = ownRun(req);
    const run = filter && (await Run.findOne({ ...filter, status: 'completed' }).lean());
    if (!run) return res.status(404).json({ error: 'Not found' });
    const { _id, suite, suiteVersion, seed, count, target, datasetSha256, results, metrics, grading, createdAt, scoring, judge, judgeMetrics } = run;
    const judged = judgeMetrics ? { scoring, judge, judgeMetrics } : {};
    res.attachment(`run-${suite}-${target?.id ?? 'model'}-${_id}.json`);
    res.json({ id: _id, suite, suiteVersion, seed, count, target, datasetSha256, createdAt, grading, ...judged, metrics, results });
  } catch (err) {
    next(err);
  }
});

export default router;
