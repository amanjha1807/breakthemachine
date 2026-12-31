import { Check } from '../models/Check.js';
import { Run } from '../models/Run.js';
import { processCheck } from './processCheck.js';
import { CodeAudit } from '../models/CodeAudit.js';
import { processAudit } from './processAudit.js';
import { processRun } from '../redteam/runSuite.js';
import { Measurement } from '../models/Measurement.js';
import { processMeasurement } from './processMeasurement.js';

// A job queue built on MongoDB, so there is no Redis to run or pay for.
// Jobs survive restarts: a job whose worker died is retried when its lock expires.
const MAX_ATTEMPTS = 3;
const LOCK_MS = 15 * 60 * 1000;
const RENEW_MS = 60 * 1000;
const KINDS = [
  [Check, processCheck],
  [CodeAudit, processAudit],
  [Run, processRun],
  [Measurement, processMeasurement],
];

// Atomically takes the oldest ready job, so two workers never take the same one.
function claimNext(Model) {
  const now = new Date();
  return Model.findOneAndUpdate(
    {
      attempts: { $lt: MAX_ATTEMPTS },
      runAfter: { $lte: now },
      $or: [
        { status: 'queued' },
        { status: 'processing', lockedAt: { $lt: new Date(now - LOCK_MS) } },
      ],
    },
    { $set: { status: 'processing', lockedAt: now, error: null }, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, new: true }
  );
}

// Jobs that crashed on their last attempt are marked failed instead of hanging.
function failAbandoned(Model) {
  return Model.updateMany(
    { status: 'processing', attempts: { $gte: MAX_ATTEMPTS }, lockedAt: { $lt: new Date(Date.now() - LOCK_MS) } },
    { $set: { status: 'failed', error: 'Processing timed out. Please try again.' } }
  );
}

async function execute(Model, job, handler) {
  // Waiting for a provider's rate limit can take minutes. Renewing the lock shows
  // that this job is still running, so it is not started a second time.
  const renew = setInterval(() => {
    Model.updateOne({ _id: job._id, status: 'processing' }, { $set: { lockedAt: new Date() } }).catch(() => {});
  }, RENEW_MS);
  try {
    await handler(job);
  } catch (err) {
    // Log the message only: never the user's text or a model answer.
    console.error(JSON.stringify({ event: 'job_error', kind: Model.modelName, id: job.id, attempt: job.attempts, msg: err.message }));
    // A permanent error (e.g. the model name does not exist) fails at once with
    // a clear reason. Temporary errors are retried quickly: 5 s, then 15 s.
    const final = err.permanent || job.attempts >= MAX_ATTEMPTS;
    const reason = err.userMessage ?? 'A temporary error occurred.';
    await Model.updateOne(
      { _id: job._id, status: 'processing' },
      final
        ? { $set: { status: 'failed', error: err.permanent ? reason : `Failed after ${job.attempts} attempts. ${reason} Please try again.` } }
        : { $set: { status: 'queued', runAfter: new Date(Date.now() + (job.attempts === 1 ? 5_000 : 15_000)) } }
    );
  } finally {
    clearInterval(renew);
  }
}

export function startWorker({ concurrency = 2, pollMs = 1000 } = {}) {
  let active = 0;
  let stopped = false;
  let timer;

  async function tick() {
    try {
      for (const [Model] of KINDS) await failAbandoned(Model);
      for (const [Model, handler] of KINDS) {
        while (active < concurrency && !stopped) {
          const job = await claimNext(Model);
          if (!job) break;
          active++;
          execute(Model, job, handler).finally(() => active--);
        }
      }
    } catch (err) {
      console.error(JSON.stringify({ event: 'worker_tick_error', msg: err.message }));
    }
    if (!stopped) timer = setTimeout(tick, pollMs);
  }

  tick();
  console.log(`Worker started (concurrency ${concurrency})`);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
