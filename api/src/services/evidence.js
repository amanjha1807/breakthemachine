import fs from 'node:fs';
import { topPassages } from '../pipeline/passages.js';
import { words, contentWords } from '../util/text.js';
import { config } from '../config.js';

// Evidence comes from Wikipedia: free, no API key, and available in English and
// Hindi (and 300+ other languages). Swap this file to use a paid search API.
// Wikimedia asks every client to identify itself with a way to contact the
// operator: set WIKI_CONTACT in .env (a URL or an email address you own).
const UA = `BreakTheMachine/1.0 (AI answer verifier${config.WIKI_CONTACT ? `; ${config.WIKI_CONTACT}` : ''})`;

export class EvidenceUnavailable extends Error {}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Up to 3 tries. On 429 / 503 it waits as long as the server asks (max 10 s).
async function wikiApi(lang, params) {
  const url = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  for (const [k, v] of Object.entries({ format: 'json', formatversion: '2', maxlag: 5, ...params })) {
    url.searchParams.set(k, String(v));
  }
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 429 || res.status === 503) {
        const wait = Math.min(10, Number(res.headers.get('retry-after')) || 2 ** attempt * 2);
        lastError = new EvidenceUnavailable(`Wikipedia is busy (HTTP ${res.status})`);
        await sleep(wait * 1000);
        continue;
      }
      if (!res.ok) throw new EvidenceUnavailable(`Wikipedia returned HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err instanceof EvidenceUnavailable ? err : new EvidenceUnavailable(`Could not reach Wikipedia (${err.name === 'TimeoutError' ? 'timed out' : err.message})`);
      if (attempt < 2) await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError;
}

async function search(lang, query, limit) {
  const data = await wikiApi(lang, { action: 'query', list: 'search', srsearch: query, srlimit: limit });
  return data.query?.search ?? [];
}

async function findOnWikipedia(claim, { lang, pages, perPage }) {
  let hits = await search(lang, claim.slice(0, 300), pages);
  if (hits.length === 0) {
    // Long sentences can match nothing. Retry with the main words only.
    const keywords = [...words(claim)].filter(w => !/^\d+$/.test(w)).slice(0, 6).join(' ');
    if (keywords) hits = await search(lang, keywords, pages);
  }
  if (hits.length === 0) return [];

  // One request for all pages' text.
  const data = await wikiApi(lang, {
    action: 'query',
    prop: 'extracts',
    explaintext: 1,
    exlimit: hits.length,
    pageids: hits.map(h => h.pageid).join('|'),
  });
  const byId = new Map((data.query?.pages ?? []).map(p => [p.pageid, p]));
  const evidence = [];
  for (const hit of hits) {
    const page = byId.get(hit.pageid);
    if (!page?.extract) continue;
    for (const p of topPassages(claim, page.extract, { keep: perPage })) {
      evidence.push({
        id: `e${evidence.length + 1}`,
        url: `https://${lang}.wikipedia.org/?curid=${hit.pageid}`,
        title: page.title,
        snippet: p.text,
        retrievedAt: new Date().toISOString(),
      });
    }
  }
  return evidence;
}

// EVIDENCE_SOURCE=offline reads a small bundled set of passages instead of the
// internet. For demos and tests without a connection ONLY: it covers a few
// topics, so most claims will get "could not verify".
let offline = null;
function findOffline(claim, { lang, perPage }) {
  offline ??= fs
    .readFileSync(new URL('../../datasets/offline-evidence.jsonl', import.meta.url), 'utf8')
    .split('\n')
    .filter(l => l.trim())
    .map(l => JSON.parse(l));
  const cw = contentWords(claim);
  const scored = offline
    .filter(d => d.lang === lang)
    .map(d => ({ d, score: [...contentWords(d.text)].filter(w => cw.has(w)).length }))
    .filter(x => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, perPage + 1);
  return scored.map(({ d }, i) => ({
    id: `e${i + 1}`,
    url: d.url,
    title: `${d.title} (offline copy)`,
    snippet: d.text,
    retrievedAt: new Date().toISOString(),
  }));
}

// Returns up to pages x perPage passages: [{ id, url, title, snippet, retrievedAt }].
export async function findEvidence(claim, { lang = 'en', pages = 3, perPage = 2 } = {}) {
  if (config.EVIDENCE_SOURCE === 'offline') return findOffline(claim, { lang, perPage });
  return findOnWikipedia(claim, { lang, pages, perPage });
}
