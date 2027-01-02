import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { CustomRun, JudgeRun, RunBatch, RunCreate } from '../schemas.js';
import { Run } from '../models/Run.js';
import { replyLang } from '../replyLanguage.js';
import { SUITES } from '../redteam/suites/index.js';
import { removeItems } from '../services/history.js';
import { listJudges, listTargets } from '../services/targets.js';
import { recommendFor, suspectMarks } from '../guide/advice.js';
import { catchMistakes, catchOf } from '../redteam/catchRate.js';
import { canJudge } from '../redteam/judge.js';
import { checkQuota, chosenJudge, chosenTargets, newRun, scoringOf, startRuns } from '../redteam/start.js';
import { CUSTOM, isSuite, judgeHeadline, rulesHeadline, suiteTitle } from '../redteam/scoring.js';

const router = Router();
router.use(authenticate);

const ownRun = req =>
  mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id, userId: req.userId } : null;

const withHeadline = run => ({ ...run, title: suiteTitle(run.suite), headline: rulesHeadline(run), judgeHeadline: judgeHeadline(run) });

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

router.post('/runs', async (req, res, next) => {
  try {
    const { suite, seed, count, targetId, scoring, judgeId } = RunCreate.parse(req.body);
    const [id] = await startRuns(req.userId, [{ suite, seed, count, scoring, judgeId, replyLang: replyLang(req) }], [targetId]);
    res.status(202).json({ id, status: 'queued' });
  } catch (err) {
    next(err);
  }
});

router.post('/runs/batch', async (req, res, next) => {
  try {
    const { suite, seed, count, targetIds, scoring, judgeId } = RunBatch.parse(req.body);
    res.status(202).json({ ids: await startRuns(req.userId, [{ suite, seed, count, scoring, judgeId, replyLang: replyLang(req) }], targetIds) });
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
    await checkQuota(req.userId, ids.length);
    const results = cases.map((c, i) => ({ caseId: `own-${i + 1}`, prompt: c.prompt, expected: c.expected || null }));
    const fields = { suite: CUSTOM, seed: 0, count: cases.length, scoring: 'judge', judge, results, replyLang: replyLang(req) };
    const runs = await Run.insertMany(targets.map(t => newRun(req.userId, fields, t)));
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
    await checkQuota(req.userId, 1);
    const { suite, suiteVersion, seed, count, targetId, target, datasetSha256 } = old;
    const results = old.results.map(({ caseId, pairId, group, prompt, expected, options, response, reason }) =>
      ({ caseId, pairId, group, prompt, expected, options, response, ...(reason === 'cut_off' ? { reason } : {}) }));
    const run = await Run.create({ userId: req.userId, suite, suiteVersion, seed, count, targetId, target, datasetSha256, results, answered: true, replyLang: replyLang(req), ...marking });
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
      .select('suite suiteVersion seed count status targetId target scoring judge metrics judgeMetrics catchRate error createdAt')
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
    const advice = recommendFor({ ...run, suspects: run.suite === 'arithmetic' ? suspectMarks(run.results) : 0 }, replyLang(req));
    const { known: _, ...rest } = withHeadline(run);
    res.json({ ...rest, advice, catchRate: catchOf(run), catchMistakes: catchMistakes(run) });
  } catch (err) {
    next(err);
  }
});

// Also stops a run that is still going: see stillWanted in redteam/runSuite.js.
router.delete('/runs/:id', async (req, res, next) => {
  try {
    const filter = ownRun(req);
    if (!filter || !(await removeItems(Run, filter))) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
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
    const { _id, suite, suiteVersion, seed, count, target, datasetSha256, results, metrics, grading, createdAt, scoring, judge, judgeMetrics, known } = run;
    const judged = judgeMetrics ? { scoring, judge, judgeMetrics } : {};
    res.attachment(`run-${suite}-${target?.id ?? 'model'}-${_id}.json`);
    res.json({ id: _id, suite, suiteVersion, seed, count, target, datasetSha256, createdAt, grading, ...judged, metrics, catchRate: catchOf(run), known, results });
  } catch (err) {
    next(err);
  }
});

export default router;
