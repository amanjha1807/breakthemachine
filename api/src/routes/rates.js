import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { config } from '../config.js';
import { RatesCreate } from '../schemas.js';
import { Measurement } from '../models/Measurement.js';
import { chosenJudge, chosenTargets } from '../redteam/start.js';
import { replyLang } from '../replyLanguage.js';
import { changedMarks, ratesFile } from '../bench/rates.js';

// Catch rate and break rate, measured together on one fixed benchmark.
const router = Router();
router.use(authenticate);

const own = req => (mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id, userId: req.userId } : null);

router.get('/', async (req, res, next) => {
  try {
    const items = await Measurement.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(30)
      .select('status targetId target scoring judge benchmark metrics error createdAt').lean();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { targetId, judgeId } = RatesCreate.parse(req.body);
    const [target] = await chosenTargets([targetId], req.userId);
    const judge = judgeId ? await chosenJudge(judgeId, req.userId) : undefined;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    if ((await Measurement.countDocuments({ userId: req.userId, createdAt: { $gte: since } })) >= config.DAILY_RUNS_PER_USER) {
      return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
    }
    const m = await Measurement.create({
      userId: req.userId, targetId, target: { id: target.id, label: target.label, model: target.model },
      scoring: judge ? 'judge' : 'rules', judge, replyLang: replyLang(req),
    });
    res.status(202).json({ id: m.id });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const filter = own(req);
    const m = filter && (await Measurement.findOne(filter).select('-userId -lockedAt').lean());
    if (!m) return res.status(404).json({ error: 'Not found' });
    // The last measurement before this one with the same model, marking and benchmark:
    // it shows whether the numbers come out the same again.
    const earlier = m.status === 'completed' ? await Measurement.findOne({
      userId: req.userId, status: 'completed', createdAt: { $lt: m.createdAt }, targetId: m.targetId,
      scoring: m.scoring, 'judge.id': m.judge?.id ?? null, 'benchmark.sha256': m.benchmark.sha256,
    }).sort({ createdAt: -1 }).lean() : null;
    res.json({
      ...m,
      earlier: earlier && {
        id: earlier._id, createdAt: earlier.createdAt, breakRate: earlier.metrics.breakRate, catchRate: earlier.metrics.catchRate,
        changed: changedMarks(m.results, earlier.results), changedKnown: changedMarks(m.known, earlier.known),
      },
    });
  } catch (err) {
    next(err);
  }
});

// The replay file: npm run reproduce, or /#/replay without an account. No user data.
router.get('/:id/export', async (req, res, next) => {
  try {
    const filter = own(req);
    const m = filter && (await Measurement.findOne({ ...filter, status: 'completed' }).lean());
    if (!m) return res.status(404).json({ error: 'Not found' });
    res.attachment(`rates-${m.target?.id ?? 'model'}-${m._id}.json`);
    res.json(ratesFile(m));
  } catch (err) {
    next(err);
  }
});

export default router;
