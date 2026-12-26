import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyReplay } from '../redteam/replay.js';

// Public on purpose: judges can check a replay file without an account.
// Pure computation on the uploaded file. No model is called and nothing is stored.
const router = Router();
const limiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.post('/verify', limiter, (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Upload the .json replay file exported from a run.' });
  if (Array.isArray(body.results) && body.results.length > 2000) return res.status(413).json({ error: 'Replay file is too large.' });
  res.json(verifyReplay(body));
});

export default router;
