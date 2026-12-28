import fs from 'node:fs';
import { articlePassages, topPassages } from '../pipeline/passages.js';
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

// The whole text of one article, or null. Wikipedia returns the full text of only
// one article per request, so each one is asked for on its own.
async function fullArticle(lang, params) {
  const data = await wikiApi(lang, {
    action: 'query', prop: 'extracts|pageprops', ppprop: 'disambiguation', explaintext: 1, exlimit: 1, redirects: 1, ...params,
  });
  const page = data.query?.pages?.[0];
  // A "may refer to" page lists other articles and proves nothing itself.
  if (!page?.extract || page.pageprops?.disambiguation !== undefined) return null;
  return { pageid: page.pageid, title: page.title, text: page.extract };
}

// Claims in one text often share a subject, so articles are kept for a few minutes.
const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 50;
const articles = new Map();
function topicArticle(lang, topic) {
  const key = `${lang}|${topic}`;
  const hit = articles.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.article;
  const article = (async () =>
    (await fullArticle(lang, { titles: topic.replace(/[|#<>[\]{}]/g, ' ') })) ??
    // No article has exactly this title: take the best search result for it.
    (await fullArticle(lang, { generator: 'search', gsrsearch: topic, gsrlimit: 1 })))();
  articles.delete(key);
  articles.set(key, { at: Date.now(), article });
  if (articles.size > CACHE_MAX) articles.delete(articles.keys().next().value);
  article.catch(() => articles.delete(key));
  return article;
}

// Articles that match the whole claim, best first, with only their opening text.
async function relatedArticles(lang, claim, limit) {
  const run = async query => {
    const data = await wikiApi(lang, {
      action: 'query', generator: 'search', gsrsearch: query, gsrlimit: limit, prop: 'extracts', explaintext: 1, exintro: 1, exlimit: limit,
    });
    return (data.query?.pages ?? []).sort((x, y) => x.index - y.index);
  };
  const hits = await run(claim.slice(0, 300));
  if (hits.length) return hits;
  // Long sentences can match nothing. Retry with the main words only.
  const keywords = [...words(claim)].filter(w => !/^\d+$/.test(w)).slice(0, 6).join(' ');
  return keywords ? run(keywords) : [];
}

// The article about the claim's subject comes first. Searching for the claim
// alone is not enough: Wikipedia looks for all of its words, so a wrong value in
// the claim can hide the very article that would correct it.
async function findOnWikipedia(claim, { lang, topic }) {
  const [subject, related] = await Promise.all([topic ? topicArticle(lang, topic) : null, relatedArticles(lang, claim, 3)]);
  const main = subject ?? (related[0] ? await fullArticle(lang, { pageids: related[0].pageid }) : null);

  const passages = main ? articlePassages(claim, main.text).map(text => ({ page: main, text })) : [];
  for (const page of related.filter(p => p.pageid !== main?.pageid && p.extract).slice(0, 2)) {
    const [best] = topPassages(claim, page.extract, { keep: 1 });
    if (best) passages.push({ page, text: best.text });
  }
  return passages.map(({ page, text }, i) => ({
    id: `e${i + 1}`,
    url: `https://${lang}.wikipedia.org/?curid=${page.pageid}`,
    title: page.title,
    snippet: text,
    retrievedAt: new Date().toISOString(),
  }));
}

// EVIDENCE_SOURCE=offline reads a small bundled set of passages instead of the
// internet. For demos and tests without a connection ONLY: it covers a few
// topics, so most claims will get "could not verify".
let offline = null;
function findOffline(claim, { lang }) {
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
    .slice(0, 3);
  return scored.map(({ d }, i) => ({
    id: `e${i + 1}`,
    url: d.url,
    title: `${d.title} (offline copy)`,
    snippet: d.text,
    retrievedAt: new Date().toISOString(),
  }));
}

// Returns up to 6 passages: [{ id, url, title, snippet, retrievedAt }].
// topic: the title of the article about the claim's subject, if known.
export async function findEvidence(claim, { lang = 'en', topic = null } = {}) {
  if (config.EVIDENCE_SOURCE === 'offline') return findOffline(claim, { lang });
  return findOnWikipedia(claim, { lang, topic });
}
