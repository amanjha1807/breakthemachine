import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { clearHistory } from '../services/history.js';

const router = Router();
router.use(authenticate);

// Deletes all red-team runs, hallucination checks and code audits of the signed-in user.
router.delete('/', async (req, res, next) => {
  try {
    res.json({ deleted: await clearHistory(req.userId) });
  } catch (err) {
    next(err);
  }
});

export default router;
