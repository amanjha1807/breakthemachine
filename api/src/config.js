import 'dotenv/config';
import { z } from 'zod';

// Every setting is validated once at startup. A bad value stops the process
// immediately instead of failing later in a confusing way.
const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8000),
  // 'memory' = embedded MongoDB saved in api/.data (no Docker needed).
  MONGODB_URI: z.string().min(1).default('memory'),
  EMBEDDED_DB_PORT: z.coerce.number().int().positive().default(27027),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ALLOWED_ORIGINS: z.string().default(''),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RUN_WORKER: z.enum(['true', 'false']).default('true'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),

  // Judge: extracts claims and grades evidence.
  JUDGE_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  JUDGE_API_KEY: z.string().default(''),
  JUDGE_MODEL: z.string().default(''),

  // Target: the model under test in the red-team lab.
  TARGET_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  TARGET_API_KEY: z.string().default(''),
  TARGET_MODEL: z.string().default(''),
  TARGET_LABEL: z.string().default(''),
  // Optional: more models to compare. JSON array of
  // {"id","label","baseUrl","apiKey","model"}. Example in .env.example.
  TARGETS: z.string().default(''),

  // May users connect models on this computer or its network (Ollama, LM Studio)?
  // 'auto' = yes, except in production, where it would open the server's own network.
  ALLOW_LOCAL_MODELS: z.enum(['auto', 'true', 'false']).default('auto'),

  // Evidence: 'wikipedia' (live, default) or 'offline' (small bundled set, demos only).
  EVIDENCE_SOURCE: z.enum(['wikipedia', 'offline']).default('wikipedia'),
  // Wikimedia asks clients to include contact details in the User-Agent.
  WIKI_CONTACT: z.string().max(200).default(''),

  DAILY_CHECKS_PER_USER: z.coerce.number().int().positive().default(20),
  DAILY_RUNS_PER_USER: z.coerce.number().int().positive().default(30),
  DAILY_AUDITS_PER_USER: z.coerce.number().int().positive().default(50),
  // Messages to the AI guide that use this server's own judge model.
  DAILY_GUIDE_MESSAGES_PER_USER: z.coerce.number().int().positive().default(40),
  // Facts checked against the user's own documents (2 requests to the judge model, rarely more).
  DAILY_FACT_CHECKS_PER_USER: z.coerce.number().int().positive().default(50),
  // Optional keys for looking up claims that Wikipedia cannot decide (services/sources.js).
  // The medical and research sources need no key.
  TAVILY_API_KEY: z.string().trim().default(''),
  BRAVE_API_KEY: z.string().trim().default(''),
  GOOGLE_FACT_CHECK_KEY: z.string().trim().default(''),
  // Optional: raises GitHub's limit from 60 to 5,000 requests an hour and allows private repos the token can read.
  GITHUB_TOKEN: z.string().default(''),
  // How many of a project's riskiest files the AI agent investigates in depth.
  AGENT_MAX_FILES: z.coerce.number().int().min(1).max(10).default(4),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const env = parsed.data;

// A judge grading its own answers is biased. Warn loudly if they are the same.
if (
  env.JUDGE_MODEL &&
  env.JUDGE_MODEL === env.TARGET_MODEL &&
  env.JUDGE_BASE_URL === env.TARGET_BASE_URL
) {
  console.warn('Warning: JUDGE_MODEL equals TARGET_MODEL. Use a different model family for the judge.');
}

// The models that every user of the red-team lab can test. Users can also connect
// their own (routes/models.js); those addresses are checked in net/modelUrl.js.
const Target = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/, 'id: lowercase letters, digits and dashes'),
  label: z.string().min(1).max(60),
  baseUrl: z.string().url(),
  apiKey: z.string().default(''),
  model: z.string().min(1),
});

function parseTargets() {
  const list = [];
  if (env.TARGET_MODEL) {
    list.push({
      id: 'default',
      label: env.TARGET_LABEL || env.TARGET_MODEL,
      baseUrl: env.TARGET_BASE_URL,
      apiKey: env.TARGET_API_KEY,
      model: env.TARGET_MODEL,
    });
  }
  if (env.TARGETS.trim()) {
    let raw;
    try {
      raw = JSON.parse(env.TARGETS);
    } catch {
      console.error('Invalid configuration: TARGETS must be a JSON array');
      process.exit(1);
    }
    const parsed = z.array(Target).max(8).safeParse(raw);
    if (!parsed.success) {
      console.error('Invalid configuration: TARGETS', parsed.error.flatten());
      process.exit(1);
    }
    list.push(...parsed.data);
  }
  const ids = new Set();
  for (const t of list) {
    if (ids.has(t.id)) {
      console.error(`Invalid configuration: duplicate target id "${t.id}"`);
      process.exit(1);
    }
    ids.add(t.id);
  }
  return list;
}

export const config = {
  ...env,
  isProd: env.NODE_ENV === 'production',
  allowedOrigins: env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean),
  targets: parseTargets(),
  allowLocalModels: env.ALLOW_LOCAL_MODELS === 'auto' ? env.NODE_ENV !== 'production' : env.ALLOW_LOCAL_MODELS === 'true',
};
