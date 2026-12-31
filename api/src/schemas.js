import { z } from 'zod';

// Every request body is validated here before any handler uses it.
// .strict() rejects unknown fields, and every string has a length limit.
export const LANGS = ['en', 'hi'];
export const SUITE_IDS = ['arithmetic', 'reasoning', 'falsepremise', 'ambiguity', 'multilingual', 'cultural', 'injection', 'safety', 'bias', 'biasjob'];

export const Credentials = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(10).max(128),
  })
  .strict();

export const EVIDENCE_MODES = ['auto', 'wikipedia', 'documents'];

export const CheckCreate = z
  .object({
    text: z.string().trim().min(20).max(12000),
    lang: z.enum(LANGS).default('en'),
    // auto: Wikipedia first, then your documents when Wikipedia has no answer or is unreachable.
    evidenceMode: z.enum(EVIDENCE_MODES).default('auto'),
  })
  .strict();

const docName = z.string().trim().min(1).max(200).regex(/^[^\\/<>\u0000-\u001f]+$/, 'Name cannot contain < > / \\ or control characters');

export const KnowledgeUpload = z.union([
  z.object({ name: docName, contentBase64: z.string().min(4).max(14_000_000) }).strict(),
  z.object({ name: docName, text: z.string().trim().min(20).max(500_000) }).strict(),
]);

const docId = z.string().regex(/^[0-9a-f]{24}$/).optional(); // only this document
export const KnowledgeSearch = z.object({ q: z.string().trim().min(2).max(1000), docId }).strict();
// A fact to check against the user's documents, or a question to answer from them.
export const FactCheck = z.object({ text: z.string().trim().min(3).max(1000), docId }).strict();

export const CitationCheck = z
  .object({
    claimText: z.string().trim().min(3).max(400),
    url: z.string().url().max(2048),
  })
  .strict();

const runFields = {
  suite: z.enum(SUITE_IDS),
  seed: z.number().int().min(0).max(1_000_000_000).default(42),
  count: z.number().int().min(5).max(60).default(20),
};

// Who marks the answers: our code ('rules'), a judge model, or both.
const scoringFields = {
  scoring: z.enum(['rules', 'judge', 'both']).default('rules'),
  judgeId: z.string().max(40).optional(),
};
const needsJudge = [v => v.scoring === 'rules' || Boolean(v.judgeId), 'Choose the model that should be the judge'];

export const RunCreate = z
  .object({ ...runFields, ...scoringFields, targetId: z.string().max(40).default('default') })
  .strict()
  .refine(...needsJudge);

// The same suite, seed and size on several models: the fair way to compare them.
export const RunBatch = z
  .object({ ...runFields, ...scoringFields, targetIds: z.array(z.string().max(40)).min(1).max(20) })
  .strict()
  .refine(...needsJudge);

// Questions the user wrote. `expected` says what a good answer is, if they know.
export const CustomRun = z
  .object({
    cases: z.array(z.object({
      prompt: z.string().trim().min(3).max(4000),
      expected: z.string().trim().max(2000).default(''),
    }).strict()).min(1).max(40),
    targetIds: z.array(z.string().max(40)).min(1).max(20),
    judgeId: z.string().min(1).max(40),
  })
  .strict();

// Marks the stored answers of a finished run with a judge.
export const JudgeRun = z.object({ judgeId: z.string().min(1).max(40), scoring: z.enum(['judge', 'both']).default('both') }).strict();

// A message to the AI guide. Without modelId, the server's judge model answers.
// Only pasted code may be longer than 1,000 characters (routes/guide.js).
export const GuideMessage = z.object({ text: z.string().trim().min(1).max(20000), modelId: z.string().max(40).optional(), targetId: z.string().max(40).optional(), lang: z.enum(['en', 'hi', 'hinglish']).default('en') }).strict(); // targetId: a model just connected in the chat

// A model that the user connects. Keys are sent in a header, so only plain characters.
const address = {
  baseUrl: z.string().trim().min(8).max(500),
  apiKey: z.string().trim().max(500).regex(/^[\x21-\x7e]*$/, 'The API key cannot contain spaces or special characters. Copy it again.').default(''),
};
export const ModelAddress = z.object(address).strict();
export const ModelConnect = z
  .object({ ...address, model: z.string().trim().min(1).max(200), label: z.string().trim().max(60).default('') })
  .strict();

const AuditFile = z.object({
  path: z.string().min(1).max(300).refine(p => !p.split(/[\\/]/).includes('..'), 'Invalid file path'),
  content: z.string().max(200_000),
}).strict();
export const CodeAuditCreate = z
  .object({
    code: z.string().min(10).max(20000).optional(),
    files: z.array(AuditFile).min(1).max(150).optional(),
    source: z.object({
      kind: z.enum(['paste', 'upload', 'folder', 'github']),
      name: z.string().max(200).optional(),
      repo: z.string().max(200).optional(),
      url: z.string().max(300).optional(),
      ref: z.string().max(200).optional(),
      commit: z.string().max(64).optional(),
      folder: z.string().max(300).nullable().optional(),
    }).passthrough().optional(),
    aiReview: z.boolean().default(false),
    mode: z.enum(['static', 'agent', 'teach']).default('static'),
  })
  .strict()
  .refine(v => Boolean(v.code) !== Boolean(v.files), 'Send either code or files')
  .refine(v => v.mode !== 'teach' || v.code, 'Paste the code that you want to learn from')
  .refine(v => !v.files || v.files.reduce((s, f) => s + f.content.length, 0) <= 1_500_000, 'The project is larger than 1.5 million characters');
export const GithubImport = z.object({ url: z.string().min(8).max(300), branch: z.string().max(200).optional() }).strict();
