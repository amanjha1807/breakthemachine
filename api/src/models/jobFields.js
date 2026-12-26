// Fields that let a MongoDB collection work as a job queue.
// The worker claims a document atomically, so two workers never take the same job.
export const jobFields = {
  status: {
    type: String,
    enum: ['queued', 'processing', 'completed', 'failed', 'deleted'],
    default: 'queued',
  },
  attempts: { type: Number, default: 0 },
  lockedAt: { type: Date, default: null },
  runAfter: { type: Date, default: () => new Date() },
  error: { type: String, default: null },
};

export function addJobIndexes(schema) {
  schema.index({ status: 1, runAfter: 1, createdAt: 1 }); // queue lookups
  schema.index({ userId: 1, createdAt: -1 }); // history and daily quota
}
