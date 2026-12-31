import mongoose from 'mongoose';
import { jobFields, addJobIndexes } from './jobFields.js';
import { REPLY_LANGS } from '../replyLanguage.js';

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
    judge: { type: new Schema({ pass: Boolean, reason: String }, { _id: false }), default: undefined }, // see redteam/judge.js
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
    replyLang: { type: String, enum: REPLY_LANGS, default: 'en' }, // the language of sentences written by the AI
    targetId: { type: String, default: 'default' },
    target: {
      id: { type: String, default: null },
      label: { type: String, default: null },
      model: { type: String, default: null },
      snapshot: { type: String, default: null }, // exact version the provider reported
    },
    scoring: { type: String, enum: ['rules', 'judge', 'both'], default: 'rules' }, // see redteam/scoring.js
    judge: {
      id: { type: String, default: null },
      label: { type: String, default: null },
      model: { type: String, default: null },
      snapshot: { type: String, default: null },
      version: { type: Number, default: null },
    },
    // True once every question was asked. The answers are saved before the judge
    // starts, so a problem with the judge never means asking the questions again.
    answered: { type: Boolean, default: false },
    datasetSha256: { type: String, default: null },
    results: { type: [resultSchema], default: [] },
    metrics: { type: Schema.Types.Mixed, default: null },
    judgeMetrics: { type: Schema.Types.Mixed, default: null },
    catchRate: { type: Schema.Types.Mixed, default: null }, // see redteam/catchRate.js
    known: { type: [Schema.Types.Mixed], default: undefined }, // a judge's marks on the known answers
    grading: { type: Number, default: null }, // see redteam/grading.js
  },
  { timestamps: true }
);

addJobIndexes(runSchema);
runSchema.index({ userId: 1, suite: 1, status: 1, createdAt: -1 }); // comparison lookups

export const Run = mongoose.model('Run', runSchema);
