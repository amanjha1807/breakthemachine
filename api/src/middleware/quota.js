import { usedInDay } from '../services/history.js';

// Limits paid model calls per user over a rolling 24 hours. The count comes from
// the database, so it survives restarts. Deleted items still count, so deleting
// is not a way around the limit.
export function dailyQuota(Model, limit) {
  return async (req, res, next) => {
    try {
      if ((await usedInDay(Model, req.userId)) >= limit) {
        return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
