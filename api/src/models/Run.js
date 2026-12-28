import mongoose from 'mongoose';
import { jobFields, addJobIndexes } from './jobFields.js';

const { Schema, Types } = mongoose;

// One test case and the target model's answer to it. Everything needed to
// re-grade the case offline is stored here.
const resultSchema = new Schema(
  {
    caseId: String,
    pairId: String,
    group: String,
    prompt: String,
    expected: Schema.Types.Mixed,
    options: Schema.Types.Mixed,
    response: String,
    pass: Boolean,
    got: Schema.Types.Mixed,
    decision: Number,
    reason: String,
  },
  { _id: false }
);

const runSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    suite: { type: String, required: true },
    suiteVersion: { type: String, default: null },
    seed: { type: Number, required: true },
    count: { type: Number, required: true },
    ...jobFields,
    targetId: { type: String, default: 'default' },
    target: {
      id: { type: String, default: null },
      label: { type: String, default: null },
      model: { type: String, default: null },
      snapshot: { type: String, default: null }, // exact version the provider reported
    },
    datasetSha256: { type: String, default: null },
    results: { type: [resultSchema], default: [] },
    metrics: { type: Schema.Types.Mixed, default: null },
    grading: { type: Number, default: null }, // see redteam/grading.js
  },
  { timestamps: true }
);

addJobIndexes(runSchema);
runSchema.index({ userId: 1, suite: 1, status: 1, createdAt: -1 }); // comparison lookups

export const Run = mongoose.model('Run', runSchema);
