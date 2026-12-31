import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { Check } from '../models/Check.js';
import { Run } from '../models/Run.js';
import { CodeAudit } from '../models/CodeAudit.js';
import { recommendFor } from '../guide/advice.js';
import { replyLang } from '../replyLanguage.js';
import { CUSTOM, judgeHeadline, rulesHeadline, suiteCategory, suiteTitle } from '../redteam/scoring.js';

const router = Router();
router.use(authenticate);

// Totals for the overview page. Counts only, per user.
router.get('/', async (req, res, next) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.userId);
    const [checkAgg, audits, runs, recentChecks, recentAudits, recentRuns, runCount] = await Promise.all([
      Check.aggregate([
        { $match: { userId, status: 'completed' } },
        {
          $group: {
            _id: null,
            checks: { $sum: 1 },
            claims: { $sum: '$summary.totalClaims' },
            supported: { $sum: '$summary.supported' },
            contradicted: { $sum: '$summary.contradicted' },
            insufficient: { $sum: '$summary.insufficientEvidence' },
            citations: { $sum: '$summary.citations' },
            citationsProblem: { $sum: '$summary.citationsProblem' },
          },
        },
      ]),
      CodeAudit.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: null,
            audits: { $sum: 1 },
            critical: { $sum: '$summary.bySeverity.critical' },
            high: { $sum: '$summary.bySeverity.high' },
            medium: { $sum: '$summary.bySeverity.medium' },
            low: { $sum: '$summary.bySeverity.low' },
          },
        },
      ]),
      Run.find({ userId, status: 'completed' }).sort({ createdAt: -1 }).limit(100).select('suite suiteVersion status target targetId judge metrics judgeMetrics seed count createdAt').lean(),
      Check.find({ userId, status: { $ne: 'deleted' } }).sort({ createdAt: -1 }).limit(5).select('status lang summary createdAt').lean(),
      CodeAudit.find({ userId, summary: { $ne: null } }).sort({ createdAt: -1 }).limit(5).select('language summary source mode risk createdAt').lean(),
      Run.find({ userId }).sort({ createdAt: -1 }).limit(8).select('suite status target targetId metrics judgeMetrics createdAt').lean(),
      Run.countDocuments({ userId, status: 'completed' }),
    ]);

    // Latest result per suite and model.
    const headlineOf = r => rulesHeadline(r) ?? judgeHeadline(r);
    const keyOf = r => `${r.suite}|${r.targetId}|${r.metrics ? 'rules' : 'judge'}`;
    // Only a run with the same questions and the same marking can show progress.
    const sameQuestions = (a, b) => a.suite !== CUSTOM && keyOf(a) === keyOf(b) && a.suiteVersion === b.suiteVersion
      && a.seed === b.seed && a.count === b.count && (a.metrics || a.judge?.id === b.judge?.id);
    const latest = new Map();
    for (const r of runs) if (!latest.has(keyOf(r))) latest.set(keyOf(r), r);
    const suites = [...latest.values()].map(r => ({
      id: r._id,
      suite: r.suite,
      title: r.metrics ? suiteTitle(r.suite) : `${suiteTitle(r.suite)} (AI judge)`,
      category: suiteCategory(r.suite),
      target: r.target,
      targetId: r.targetId,
      seed: r.seed,
      count: r.count,
      createdAt: r.createdAt,
      headline: headlineOf(r),
      before: headlineOf(runs.slice(runs.indexOf(r) + 1).find(x => sameQuestions(r, x)) ?? {}),
      advice: recommendFor(r, replyLang(req)),
    }));

    res.json({
      verifier: checkAgg[0] ?? { checks: 0, claims: 0, supported: 0, contradicted: 0, insufficient: 0, citations: 0, citationsProblem: 0 },
      code: audits[0] ?? { audits: 0, critical: 0, high: 0, medium: 0, low: 0 },
      redteam: { runs: runCount, latest: suites },
      recentChecks,
      recentAudits,
      recentRuns: recentRuns.map(r => ({ id: r._id, title: suiteTitle(r.suite), status: r.status, target: r.target, targetId: r.targetId, createdAt: r.createdAt, headline: headlineOf(r) })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
