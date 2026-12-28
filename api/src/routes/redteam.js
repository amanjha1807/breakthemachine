import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { RunCreate, RunBatch } from '../schemas.js';
import { Run } from '../models/Run.js';
import { SUITES } from '../redteam/suites/index.js';
import { config } from '../config.js';

const router = Router();
router.use(authenticate);

const ownRun = req =>
  mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id, userId: req.userId } : null;

const publicTarget = t => ({ id: t.id, label: t.label, model: t.model });
const headlineOf = run => (run.metrics && SUITES[run.suite]?.headline ? SUITES[run.suite].headline(run.metrics) : null);
const withHeadline = run => ({ ...run, title: SUITES[run.suite]?.title ?? run.suite, headline: headlineOf(run) });

router.get('/suites', (req, res) => {
  res.json({
    targets: config.targets.map(publicTarget),
    suites: Object.entries(SUITES).map(([id, s]) => ({
      id,
      title: s.title,
      category: s.category,
      oracle: s.oracle,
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

function unknownTargets(ids) {
  return ids.filter(id => !config.targets.some(t => t.id === id));
}

// The target models are fixed by the server operator in .env. Users cannot point
// the lab at an arbitrary URL, so it can only test models the operator may test.
router.post('/runs', async (req, res, next) => {
  try {
    if (config.targets.length === 0) return res.status(503).json({ error: 'No target model is configured. Set TARGET_MODEL or TARGETS in api/.env.' });
    const { suite, seed, count, targetId } = RunCreate.parse(req.body);
    if (unknownTargets([targetId]).length) return res.status(400).json({ error: `Unknown target model "${targetId}"` });
    if (!(await checkQuota(req.userId, 1))) return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
    const run = await Run.create({ userId: req.userId, suite, seed, count, targetId });
    res.status(202).json({ id: run.id, status: run.status });
  } catch (err) {
    next(err);
  }
});

router.post('/runs/batch', async (req, res, next) => {
  try {
    const { suite, seed, count, targetIds } = RunBatch.parse(req.body);
    const ids = [...new Set(targetIds)];
    const bad = unknownTargets(ids);
    if (bad.length) return res.status(400).json({ error: `Unknown target model(s): ${bad.join(', ')}` });
    if (!(await checkQuota(req.userId, ids.length))) return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
    const runs = await Run.insertMany(ids.map(targetId => ({ userId: req.userId, suite, seed, count, targetId })));
    res.status(202).json({ ids: runs.map(r => r.id) });
  } catch (err) {
    next(err);
  }
});

router.get('/runs', async (req, res, next) => {
  try {
    const filter = { userId: req.userId };
    if (req.query.suite && SUITES[req.query.suite]) filter.suite = String(req.query.suite);
    const items = await Run.find(filter)
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(req.query.limit) || 50, 100))
      .select('suite suiteVersion seed count status targetId target metrics error createdAt')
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
      .select('suite suiteVersion seed count targetId target metrics createdAt')
      .lean();
    const latest = new Map();
    for (const r of runs) {
      const key = `${r.targetId}|${r.seed}|${r.count}`;
      if (!latest.has(key)) latest.set(key, r);
    }
    // Group by (seed, count) so only like-for-like runs sit in one table.
    const groups = new Map();
    for (const r of latest.values()) {
      const key = `${r.seed}|${r.count}`;
      if (!groups.has(key)) groups.set(key, { seed: r.seed, count: r.count, runs: [] });
      groups.get(key).runs.push(withHeadline(r));
    }
    res.json({ suite, title: SUITES[suite].title, groups: [...groups.values()] });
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
    const { _id, suite, suiteVersion, seed, count, target, datasetSha256, results, metrics, grading, createdAt } = run;
    res.attachment(`run-${suite}-${target?.id ?? 'model'}-${_id}.json`);
    res.json({ id: _id, suite, suiteVersion, seed, count, target, datasetSha256, createdAt, grading, metrics, results });
  } catch (err) {
    next(err);
  }
});

export default router;
