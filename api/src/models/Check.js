import mongoose from 'mongoose';
import { jobFields, addJobIndexes } from './jobFields.js';
import { REPLY_LANGS } from '../replyLanguage.js';

const { Schema, Types } = mongoose;

const sourceSchema = new Schema(
  {
    kind: { type: String, enum: ['wikipedia', 'document', 'who', 'medlineplus', 'pubmed', 'europepmc', 'crossref', 'factcheck', 'tavily', 'brave'], default: 'wikipedia' },
    url: String,
    title: String,
    snippet: String,
    retrievedAt: String,
    docId: { type: String, default: null },
    page: { type: Number, default: null },
  },
  { _id: false }
);

const claimSchema = new Schema(
  {
    claimId: String,
    text: { type: String, required: true },
    from: { type: [String], default: undefined }, // the sentences of the text that the fact was taken from
    type: { type: String, enum: ['factual', 'opinion', 'prediction', 'not_checkable'] },
    verdict: {
      type: String,
      enum: ['SUPPORTED', 'CONTRADICTED', 'INSUFFICIENT_EVIDENCE', 'NOT_CHECKABLE'],
    },
    explanation: { type: String, default: '' },
    correctFact: { type: String, default: null }, // only on CONTRADICTED claims, backed by the cited sources
    sources: { type: [sourceSchema], default: [] },
    judgeSnapshot: { type: String, default: null },
    evidenceError: { type: Boolean, default: undefined },
    evidenceSource: { type: String, enum: ['wikipedia', 'documents', 'more', null], default: null },
    // The other sources that were searched, by name, and those that could not be reached.
    searched: { type: [String], default: undefined },
    notReached: { type: [String], default: undefined },
  },
  { _id: false }
);

const checkSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, maxlength: 12000 },
    lang: { type: String, enum: ['en', 'hi'], default: 'en' },
    replyLang: { type: String, enum: REPLY_LANGS, default: 'en' }, // the language of sentences written by the AI
    evidenceMode: { type: String, enum: ['auto', 'wikipedia', 'documents'], default: 'wikipedia' },
    knowledge: { type: Schema.Types.Mixed, default: null },
    ...jobFields,
    claims: { type: [claimSchema], default: [] },
    citations: { type: [Schema.Types.Mixed], default: [] },
    summary: { type: Schema.Types.Mixed, default: null },
    promptVersion: { type: String, default: null },
    judgeModel: { type: String, default: null },
    // Raw text is personal data. MongoDB deletes the whole check after this date.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

addJobIndexes(checkSchema);
checkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Check = mongoose.model('Check', checkSchema);
