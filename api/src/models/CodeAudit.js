import mongoose from 'mongoose';
import { jobFields } from './jobFields.js';
import { REPLY_LANGS } from '../replyLanguage.js';

const { Schema, Types } = mongoose;

const codeAuditSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    language: { type: String, required: true },
    // static: scanners only, done in the request. agent: queued for the AI security agent.
    // teach: queued for a lesson about pasted code (codeaudit/teach.js).
    mode: { type: String, enum: ['static', 'agent', 'teach'], default: 'static' },
    ...jobFields,
    replyLang: { type: String, enum: REPLY_LANGS, default: 'en' }, // the language of sentences written by the AI
    trace: { type: [Schema.Types.Mixed], default: [] },
    agent: { type: Schema.Types.Mixed, default: null },
    lesson: { type: Schema.Types.Mixed, default: null },
    risk: { type: Schema.Types.Mixed, default: null },
    patchedCode: { type: String, default: null },
    patchedSummary: { type: Schema.Types.Mixed, default: null },
    // Single snippet (older audits) or a project of files.
    code: { type: String, default: null, maxlength: 20000 },
    files: { type: [{ _id: false, path: String, language: String, code: String }], default: undefined },
    source: { type: Schema.Types.Mixed, default: null },
    fileStats: { type: [Schema.Types.Mixed], default: undefined },
    patchedFiles: { type: [Schema.Types.Mixed], default: undefined },
    patchDiff: { type: String, default: null },
    parseErrors: { type: [Schema.Types.Mixed], default: undefined },
    durationMs: Number,
    auditorVersion: String,
    findings: { type: [Schema.Types.Mixed], default: [] },
    summary: { type: Schema.Types.Mixed, default: null },
    scanners: { type: Schema.Types.Mixed, default: null },
    ai: { type: Schema.Types.Mixed, default: null },
    aiError: { type: String, default: null },
    parseError: { type: String, default: null },
    // Code can contain secrets. MongoDB deletes the whole audit after this date.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

codeAuditSchema.index({ userId: 1, createdAt: -1 });
codeAuditSchema.index({ status: 1, runAfter: 1, createdAt: 1 });
codeAuditSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CodeAudit = mongoose.model('CodeAudit', codeAuditSchema);
