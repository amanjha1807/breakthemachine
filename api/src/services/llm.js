import OpenAI from 'openai';
import { config } from '../config.js';
import { parseJsonLoose } from '../util/json.js';
import { guardedFetch } from '../net/modelUrl.js';
import { UnsafeUrlError } from '../net/safeFetch.js';
import { createLimiter } from './rateLimit.js';
import { SERVER_JUDGE } from './targets.js';

// The OpenAI SDK talks to any OpenAI-compatible endpoint: OpenAI, Groq, Gemini,
// OpenRouter, or a free local model through Ollama. Only the base URL changes.
// Retries are done by the limiter, which makes all calls to a model wait together.
function makeClient(baseURL, apiKey, options = {}) {
  const client = new OpenAI({ baseURL, apiKey: apiKey || 'not-needed', timeout: 60_000, maxRetries: 0, ...options });
  const limit = createLimiter();
  return { client, complete: params => limit(() => client.chat.completions.create(params)) };
}

const judge = makeClient(config.JUDGE_BASE_URL, config.JUDGE_API_KEY);

// Models that users connect go through a fetch that checks the address (net/modelUrl.js).
const safeModelFetch = guardedFetch({ allowLocal: config.allowLocalModels });

// http:// is only allowed for a model on this computer or its network. Such a model
// can be slow, so it gets one question at a time and more time for each. Asking a
// slow model again would take as long again, so running out of time is final.
const LOCAL_TIMEOUT = 600_000;
const isLocal = baseUrl => baseUrl.startsWith('http:');
function connectedClient({ baseUrl, apiKey }) {
  if (!isLocal(baseUrl)) return makeClient(baseUrl, apiKey, { fetch: safeModelFetch });
  const entry = makeClient(baseUrl, apiKey, { fetch: safeModelFetch, timeout: LOCAL_TIMEOUT });
  const limit = createLimiter({ maxParallel: 1 });
  const ask = params => entry.client.chat.completions.create(params).catch(err => {
    if (err instanceof OpenAI.APIConnectionTimeoutError) err.permanent = true;
    throw err;
  });
  return { ...entry, complete: params => limit(() => ask(params)) };
}

// One client per tested model, shared by all its runs, so they wait for its rate
// limit together. A connected model is never edited, only removed, so its id is enough.
const targetClients = new Map();
function clientFor(target) {
  if (target.id === SERVER_JUDGE) return judge; // the same rate limit as the other judge calls
  if (!targetClients.has(target.id)) {
    targetClients.set(target.id, target.mine ? connectedClient(target) : makeClient(target.baseUrl, target.apiKey));
  }
  return targetClients.get(target.id);
}

export const judgeConfigured = () => Boolean(config.JUDGE_MODEL);

// Turns provider errors into a clear message. Errors that retrying cannot fix
// (wrong model name, bad key, bad request) are marked permanent, so the job
// fails at once instead of waiting through every retry.
function explain(err, model, who) {
  const s = err?.status;
  if (typeof s !== 'number') return who === 'tested' ? explainConnection(err, model) : err;
  const msgs = {
    400: who === 'tested'
      ? `The provider rejected the request for "${model}" (400): ${String(err.message).replace(/^400 /, '').slice(0, 300)}`
      : `The ${who} model "${model}" rejected the request (400). Check the model name and that it supports JSON output.`,
    401: `The AI provider rejected the API key for the ${who} model (401). Check the API key.`,
    403: `The AI provider refused access to "${model}" (403). The key may not have access to this model or free tier.`,
    404: `The ${who} model "${model}" was not found (404). The provider may have retired it. Use a current model name, and check that the address is right.`,
    413: `This is too long for your plan of "${model}" (413). Try again with a shorter text or a smaller part of the code.`,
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

// No answer at all: a wrong address, a program that is not running, or a time-out.
function explainConnection(err, model) {
  const causes = [];
  for (let e = err; e && causes.length < 6; e = e.cause) causes.push(e, ...(e.errors ?? []));
  const unsafe = causes.find(e => e instanceof UnsafeUrlError);
  const code = causes.find(e => typeof e.code === 'string')?.code;
  if (unsafe) {
    err.userMessage = unsafe.message;
    err.permanent = true;
  } else if (code === 'ENOTFOUND') err.userMessage = 'That address does not exist. Check it for typing mistakes.';
  else if (code === 'ECONNREFUSED') err.userMessage = 'Nothing is running at that address. If the model is on your computer, start it (for example Ollama) and try again.';
  else if (/Timeout/.test(err?.constructor?.name)) err.userMessage = `"${model}" took too long to answer.`;
  else if (/^APIConnection/.test(err?.constructor?.name)) err.userMessage = 'Could not connect to that address. Check it, and check your internet connection.';
  return err;
}

const notAnApi = () =>
  Object.assign(new Error('Not an OpenAI-compatible answer'), {
    userMessage: 'Something answered at that address, but not in the format of an AI API. Check the address: it usually ends in /v1.',
    permanent: true,
  });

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

// Text call to the judge model, for long answers. One request can be bigger than a
// free plan allows in a minute (Groq: "Limit 8000, Requested 9100"). The room kept for
// the answer counts too, so it is made smaller once, but never below minTokens.
export async function askText({ system, user, maxTokens, minTokens }) {
  if (!config.JUDGE_MODEL) {
    const err = new Error('The judge model is not configured. Set JUDGE_MODEL in api/.env.');
    err.status = 503;
    throw err;
  }
  const send = max_tokens => judge.complete({
    model: config.JUDGE_MODEL,
    temperature: 0,
    max_tokens,
    // gpt-oss thinks before it answers, and that uses up the same room.
    ...(/gpt-oss/i.test(config.JUDGE_MODEL) ? { reasoning_effort: 'low' } : {}),
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  });
  const res = await send(maxTokens).catch(err => {
    const smaller = roomLeft(err, maxTokens);
    if (smaller === null || smaller < minTokens) throw err;
    return send(smaller);
  }).catch(err => { throw explain(err, config.JUDGE_MODEL, 'judge'); });
  return {
    text: res.choices[0]?.message?.content ?? '',
    cutOff: res.choices[0]?.finish_reason === 'length',
    snapshot: res.model ?? config.JUDGE_MODEL,
  };
}

// How many answer tokens fit when the provider says that the request was too large.
export function roomLeft(err, maxTokens) {
  const m = err?.status === 413 && String(err.message).match(/Limit:? (\d+), Requested:? (\d+)/i);
  return m ? maxTokens - (Number(m[2]) - Number(m[1])) - 50 : null;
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

// Some newer models refuse a setting that others need: OpenAI's want
// max_completion_tokens instead of max_tokens, and several (OpenAI, Claude) accept
// only their own temperature. Returns the settings to try next, or null.
export function adaptParams(params, err) {
  if (err?.status !== 400) return null;
  const about = `${err.param ?? ''} ${err.message ?? ''}`;
  if ('max_tokens' in params && /max_completion_tokens/.test(about)) {
    const { max_tokens, ...rest } = params;
    return { ...rest, max_completion_tokens: max_tokens };
  }
  if ('temperature' in params && /temperature/i.test(about)) {
    const { temperature, ...rest } = params;
    return rest;
  }
  return null;
}

// Sends one question. `entry` remembers the refused settings, so only the first
// questions of a model are asked twice.
async function askOnce(entry, send, { model, user, maxTokens }) {
  let params = { model, temperature: 0, max_tokens: maxTokens, messages: [{ role: 'user', content: user }] };
  for (const err of entry.refusals ?? []) params = adaptParams(params, err) ?? params;
  for (;;) {
    try {
      const res = await send(params);
      if (!Array.isArray(res?.choices)) throw notAnApi();
      return {
        text: res.choices[0]?.message?.content ?? '',
        cutOff: res.choices[0]?.finish_reason === 'length',
        snapshot: res.model ?? model,
      };
    } catch (err) {
      const next = adaptParams(params, err);
      if (!next) throw err.userMessage ? err : explain(err, model, 'tested');
      entry.refusals = [...(entry.refusals ?? []), err];
      params = next;
    }
  }
}

// Plain-text call to a model under test. No system prompt, so we test the
// model as a normal user would meet it. cutOff: the answer hit the output limit.
export function askTarget({ target, user, maxTokens }) {
  const entry = clientFor(target);
  return askOnce(entry, entry.complete, { model: target.model, user, maxTokens });
}

// ---------- Connecting a model ----------
// Someone is waiting for these, so they fail at once instead of retrying.
export function tryTarget({ baseUrl, apiKey, model }) {
  const { client } = connectedClient({ baseUrl, apiKey });
  return askOnce({}, params => client.chat.completions.create(params), { model, user: 'Reply with one word: ready', maxTokens: 1000 });
}

const NOT_CHAT = /embed|whisper|transcribe|tts|speech|dall-e|image|imagen|veo|sora|moderation|rerank|realtime/i;

export async function listModels({ baseUrl, apiKey, timeout = 20_000 }) {
  const { client } = connectedClient({ baseUrl, apiKey });
  // Claude's model list needs its own headers; the rest of its API accepts the usual one.
  const headers = new URL(baseUrl).hostname === 'api.anthropic.com' ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : {};
  try {
    const res = await client.get('/models', { headers, timeout });
    if (!res || typeof res !== 'object' || !('data' in res)) throw notAnApi();
    const ids = (Array.isArray(res.data) ? res.data : []) // Ollama sends null when it has no models
      .map(m => (typeof m?.id === 'string' ? m.id.replace(/^models\//, '').slice(0, 200) : '')) // Gemini: "models/gemini-..."
      .filter(id => id && !NOT_CHAT.test(id));
    return [...new Set(ids)].sort().slice(0, 1000);
  } catch (err) {
    if (err.userMessage) throw err;
    explain(err, 'the model list', 'tested');
    if (err.status === 404) err.userMessage = 'This provider does not offer a list of models at that address.';
    throw err;
  }
}

// The usual programs for running a model on your own computer, at their usual address.
export const LOCAL_PROGRAMS = [
  { id: 'ollama', baseUrl: 'http://localhost:11434/v1' },
  { id: 'lmstudio', baseUrl: 'http://localhost:1234/v1' },
  { id: 'jan', baseUrl: 'http://localhost:1337/v1' },
  { id: 'llamacpp', baseUrl: 'http://localhost:8080/v1' },
];

// Looks which of them are running. Windows takes about 2 seconds to report that
// nothing is there, so they are all asked at the same time.
export async function findLocalPrograms(programs = LOCAL_PROGRAMS) {
  const found = await Promise.all(programs.map(async p => {
    try {
      return { ...p, models: await listModels({ baseUrl: p.baseUrl, apiKey: '', timeout: 5000 }) };
    } catch (err) {
      return err.status === 401 || err.status === 403 ? { ...p, models: [], needsKey: true } : null;
    }
  }));
  return found.filter(Boolean);
}
