import mongoose from 'mongoose';
import { jobFields, addJobIndexes } from './jobFields.js';
import { REPLY_LANGS } from '../replyLanguage.js';

const { Schema, Types } = mongoose;
const model = { id: String, label: String, model: String, snapshot: String };

// One measurement of the catch rate and the break rate of a model (bench/rates.js).
const schema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    ...jobFields,
    replyLang: { type: String, enum: REPLY_LANGS, default: 'en' },
    targetId: { type: String, required: true },
    target: model,
    scoring: { type: String, enum: ['rules', 'judge'], default: 'rules' },
    judge: { ...model, version: Number },
    benchmark: { version: String, sha256: String },
    // The answers are saved before marking, so a judge that fails never means asking again.
    answered: { type: Boolean, default: false },
    results: { type: [Schema.Types.Mixed], default: [] },
    known: { type: [Schema.Types.Mixed], default: [] },
    metrics: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);
addJobIndexes(schema);

export const Measurement = mongoose.model('Measurement', schema);
