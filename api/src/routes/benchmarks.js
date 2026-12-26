import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth.js';
import { runCodeBenchmark } from '../codeaudit/benchmark.js';
import { measureVerifier, savedReport, SETS } from '../bench/verifier.js';
import { judgeConfigured } from '../services/llm.js';

const router = Router();
router.use(authenticate);

// One verifier benchmark at a time per server: each item costs judge calls.
const job = { set: null, done: 0, total: 0, startedAt: null, error: null };

const summary = r =>
  r && {
    set: r.set,
    items: r.items,
    vulnerable: r.vulnerable ?? null,
    clean: r.clean ?? null,
    datasetSha256: r.datasetSha256,
    judgeModel: r.judgeModel ?? null,
    promptVersion: r.promptVersion ?? null,
    auditorVersion: r.auditorVersion ?? null,
    generatedAt: r.generatedAt ?? null,
    catchRate: r.catchRate,
    falsePositiveRate: r.falsePositiveRate,
    precision: r.precision ?? null,
    records: r.records,
  };

router.get('/', async (req, res, next) => {
  try {
    const code = await runCodeBenchmark(); // offline and fast: always run live
    res.json({
      code: { ...summary(code), generatedAt: new Date().toISOString(), live: true },
      factuality: summary(savedReport('factuality')),
      citations: summary(savedReport('citations')),
      job: { ...job, running: Boolean(job.set) },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/verifier', async (req, res, next) => {
  try {
    const { set } = z.object({ set: z.enum(SETS) }).strict().parse(req.body);
    if (!judgeConfigured()) return res.status(503).json({ error: 'The judge model is not configured. Set JUDGE_MODEL in api/.env.' });
    if (job.set) return res.status(409).json({ error: `A ${job.set} benchmark is already running.` });
    Object.assign(job, { set, done: 0, total: 0, startedAt: new Date().toISOString(), error: null });
    measureVerifier(set, (done, total) => Object.assign(job, { done, total }))
      .catch(err => {
        job.error = err.message;
        console.error(JSON.stringify({ event: 'benchmark_error', set, msg: err.message }));
      })
      .finally(() => {
        job.set = null;
      });
    res.status(202).json({ started: set });
  } catch (err) {
    next(err);
  }
});

export default router;
