// Limits paid model calls per user over a rolling 24 hours. The count comes from
// the database, so it survives restarts. Deleted checks still count, so deleting
// is not a way around the limit.
export function dailyQuota(Model, limit) {
  return async (req, res, next) => {
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const used = await Model.countDocuments({ userId: req.userId, createdAt: { $gte: since } });
      if (used >= limit) {
        return res.status(429).json({ error: 'Daily limit reached. Try again later.' });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
