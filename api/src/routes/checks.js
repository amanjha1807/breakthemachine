import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { dailyQuota } from '../middleware/quota.js';
import { Check } from '../models/Check.js';
import { CheckCreate } from '../schemas.js';
import { config } from '../config.js';
import { replyLang } from '../replyLanguage.js';
import { KnowledgeDoc } from '../models/KnowledgeDoc.js';

const router = Router();
router.use(authenticate); // every route below needs a valid token

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // raw text is kept for 7 days

// Every query filters by the owner. Someone else's check gives the same 404
// as a missing one, so the API never reveals that it exists.
const ownCheck = req =>
  mongoose.isValidObjectId(req.params.id)
    ? { _id: req.params.id, userId: req.userId, status: { $ne: 'deleted' } }
    : null;

router.post('/', dailyQuota(Check, config.DAILY_CHECKS_PER_USER), async (req, res, next) => {
  try {
    const { text, lang, evidenceMode } = CheckCreate.parse(req.body);
    if (evidenceMode === 'documents' && !(await KnowledgeDoc.exists({ userId: req.userId }))) {
      return res.status(400).json({ error: 'Your knowledge base is empty. Add a document first, or use Wikipedia.' });
    }
    const check = await Check.create({
      userId: req.userId,
      text,
      lang,
      evidenceMode,
      replyLang: replyLang(req),
      expiresAt: new Date(Date.now() + RETENTION_MS),
    });
    // The worker picks it up. The client polls GET /:id for the result.
    res.status(202).json({ id: check.id, status: check.status });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const items = await Check.find({ userId: req.userId, status: { $ne: 'deleted' } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('status lang evidenceMode summary createdAt')
      .lean();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const filter = ownCheck(req);
    const check = filter && (await Check.findOne(filter).select('-userId -lockedAt').lean());
    if (!check) return res.status(404).json({ error: 'Not found' });
    res.json(check);
  } catch (err) {
    next(err);
  }
});

// Deleting wipes the content at once. The empty record stays until its TTL so
// the daily quota still counts it.
router.delete('/:id', async (req, res, next) => {
  try {
    const filter = ownCheck(req);
    const result = filter && (await Check.updateOne(filter, {
      $set: { status: 'deleted', text: '[deleted]', claims: [], citations: [], summary: null },
    }));
    if (!result?.matchedCount) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
