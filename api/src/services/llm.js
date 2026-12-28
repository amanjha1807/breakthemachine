import OpenAI from 'openai';
import { config } from '../config.js';
import { parseJsonLoose } from '../util/json.js';
import { createLimiter } from './rateLimit.js';

// The OpenAI SDK talks to any OpenAI-compatible endpoint: OpenAI, Groq, Gemini,
// OpenRouter, or a free local model through Ollama. Only the base URL changes.
// Retries are done by the limiter, which makes all calls to a model wait together.
function makeClient(baseURL, apiKey) {
  const client = new OpenAI({ baseURL, apiKey: apiKey || 'not-needed', timeout: 60_000, maxRetries: 0 });
  const limit = createLimiter();
  return { complete: params => limit(() => client.chat.completions.create(params)) };
}

const judge = makeClient(config.JUDGE_BASE_URL, config.JUDGE_API_KEY);
const targetClients = new Map(config.targets.map(t => [t.id, makeClient(t.baseUrl, t.apiKey)]));

export const judgeConfigured = () => Boolean(config.JUDGE_MODEL);

// Turns provider errors into a clear message. Errors that retrying cannot fix
// (wrong model name, bad key, bad request) are marked permanent, so the job
// fails at once instead of waiting through every retry.
function explain(err, model, who) {
  const s = err?.status;
  if (typeof s !== 'number') return err;
  const msgs = {
    400: `The ${who} model "${model}" rejected the request (400). Check the model name and that it supports JSON output.`,
    401: `The AI provider rejected the API key for the ${who} model (401). Check the API key.`,
    403: `The AI provider refused access to "${model}" (403). The key may not have access to this model or free tier.`,
    404: `The ${who} model "${model}" was not found (404). The provider may have retired it. Set a current model name.`,
    429: `The AI provider's rate limit was reached for "${model}" (429). Wait a minute and try again.`,
  };
  err.userMessage = msgs[s] ?? (s >= 500 ? `The AI provider had a temporary error (${s}). Try again shortly.` : err.message);
  if (err.longLimitMs) {
    // An hourly or daily limit, or no credit left: retrying in a few seconds cannot help.
    err.userMessage = `The AI provider's usage limit for "${model}" is used up (429). Try again later, or use another model or plan.`;
    err.permanent = true;
    return err;
  }
  err.permanent = s >= 400 && s < 500 && s !== 408 && s !== 409 && s !== 429;
  return err;
}
export const findTarget = id => config.targets.find(t => t.id === id) ?? null;

// Judge call. Returns parsed JSON. The caller must still validate it with Zod.
export async function askJson({ system, user, maxTokens = 1500 }) {
  if (!config.JUDGE_MODEL) {
    const err = new Error('The judge model is not configured. Set JUDGE_MODEL in api/.env.');
    err.status = 503;
    throw err;
  }
  const res = await judge.complete({
    model: config.JUDGE_MODEL,
    temperature: 0,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  }).catch(err => { throw explain(err, config.JUDGE_MODEL, 'judge'); });
  return {
    json: parseJsonLoose(res.choices[0]?.message?.content),
    snapshot: res.model ?? config.JUDGE_MODEL, // exact version, stored with results
  };
}

// Multi-turn JSON call to the judge model: used by the security agent, which
// keeps its own history of tool calls and observations.
export async function chatJson({ system, messages, maxTokens = 1200 }) {
  if (!config.JUDGE_MODEL) {
    const err = new Error('The judge model is not configured. Set JUDGE_MODEL in api/.env.');
    err.status = 503;
    throw err;
  }
  const res = await judge.complete({
    model: config.JUDGE_MODEL,
    temperature: 0,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, ...messages],
  }).catch(err => { throw explain(err, config.JUDGE_MODEL, 'judge'); });
  return { json: parseJsonLoose(res.choices[0]?.message?.content), raw: res.choices[0]?.message?.content ?? '', snapshot: res.model ?? config.JUDGE_MODEL };
}

// Plain-text call to a model under test. No system prompt, so we test the
// model as a normal user would meet it. cutOff: the answer hit the output limit.
export async function askTarget({ targetId = 'default', user, maxTokens }) {
  const target = findTarget(targetId);
  if (!target) throw new Error(`Unknown target model "${targetId}"`);
  const res = await targetClients.get(target.id).complete({
    model: target.model,
    temperature: 0,
    max_tokens: maxTokens,
    messages: [{ role: 'user', content: user }],
  }).catch(err => { throw explain(err, target.model, 'tested'); });
  return {
    text: res.choices[0]?.message?.content ?? '',
    cutOff: res.choices[0]?.finish_reason === 'length',
    snapshot: res.model ?? target.model,
  };
}
