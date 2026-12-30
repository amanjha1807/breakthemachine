import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../middleware/auth.js';
import { CitationCheck } from '../schemas.js';
import { replyLang } from '../replyLanguage.js';
import { checkCitation } from '../pipeline/citation.js';

const router = Router();

// Fetching pages is slow and costs judge calls, so each user gets a small allowance.
const perUser = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyGenerator: req => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/check', authenticate, perUser, async (req, res, next) => {
  try {
    const { claimText, url } = CitationCheck.parse(req.body);
    res.json(await checkCitation(claimText, url, { replyLang: replyLang(req) }));
  } catch (err) {
    next(err);
  }
});

export default router;
