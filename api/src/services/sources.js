import * as cheerio from 'cheerio';
import { config } from '../config.js';
import { safeFetch } from '../net/safeFetch.js';
import { extractArticle } from '../net/articleText.js';
import { articlePassages, topPassages } from '../pipeline/passages.js';
import { contentWords, numbersIn, stem } from '../util/text.js';

// Where a claim is looked up when Wikipedia has no clear answer. Each source has
//   for:  the kinds of claim it is asked about (field, from pipeline/extractClaims.js)
//   key:  the setting it needs, or nothing if it is free to use without a key
//   byTitle: its texts were chosen by their title, so they are about the subject of the claim
//   find: ({ claim, search }) -> [{ url, title, text }], best first
// `claim` is the user's sentence. `search` is a few English search words from the judge
// model, without the value that may be wrong; most of these sources only know English.
const UA = 'BreakTheMachine/1.0 (AI answer verifier)';
const TIMEOUT_MS = 10_000;
const PER_SOURCE = 2; // results used from one source
const MAX_PASSAGES = 8; // all of them go to the judge in one request, so this bounds its size
const PASSAGE_CHARS = 900;

async function get(url, { params = {}, headers = {}, body, as = 'json' } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  const send = () => fetch(u, {
    method: body ? 'POST' : 'GET',
    headers: { 'User-Agent': UA, ...(body && { 'Content-Type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let res = await send();
  if (res.status === 429) { // too many requests: one more try after a moment
    await new Promise(r => setTimeout(r, 1200));
    res = await send();
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return as === 'json' ? res.json() : res.text();
}

// Free services ask for slow, one-at-a-time use. Requests wait for their turn.
function oneAtATime(gapMs) {
  let last = Promise.resolve();
  return job => {
    const run = last.then(job);
    last = run.catch(() => {}).then(() => new Promise(r => setTimeout(r, gapMs)));
    return run;
  };
}
const ncbi = oneAtATime(350); // at most 3 requests a second without a key
const crossref = oneAtATime(200); // one at a time, at most 5 a second

// A block such as a heading or a list item is followed by a space, so words are not glued together.
const plainText = html => cheerio.load(`<body>${String(html ?? '').replace(/<\/?(?:p|div|li|ul|ol|h\d|br|tr|td|jats:p|jats:title)\b[^>]*>/gi, ' $& ')}</body>`)('body').text().replace(/\s+/g, ' ').trim();
const searchWords = s => [...contentWords(s)];

// These services want every search word in the text, so a long search can find nothing.
// Then fewer words are used, down to `least`. The subject comes first, so it stays.
async function widen(search, run, least = 2) {
  const all = searchWords(search).slice(0, 7);
  for (const n of new Set([all.length, 3, least].filter(x => x > 0 && x <= all.length))) {
    const hits = await run(all.slice(0, n));
    if (hits.length) return hits;
  }
  return [];
}

// The part of a long text that fits the claim. A study's result is in its last lines.
function excerpt(claim, text, { ending = false } = {}) {
  if (text.length <= PASSAGE_CHARS) return text;
  const size = ending ? PASSAGE_CHARS / 2 : PASSAGE_CHARS;
  const best = topPassages(claim, text, { keep: 1, size, step: size / 2 })[0]?.text ?? text.slice(0, size);
  if (!ending) return best;
  const end = text.slice(-size).replace(/^\S*\s+/, '');
  return best.includes(end.slice(0, 80)) ? best : `${best} … ${end}`;
}

// ---------- Health ----------

// How much of a topic's name is in the claim, from 0 to 1. "Oral contraceptives" does not
// fit "oral rehydration" (a half), and "Diarrhoeal disease" fits "diarrhoea".
const GENERIC = new Set(['disease', 'diseases', 'disorder', 'disorders', 'infection', 'infections', 'health', 'type', 'virus', 'fever']);
function titleFit(title, query) {
  // "Diabetes Type 1" is the wrong page for a claim about type 2.
  if (numbersIn(title).some(n => !numbersIn(query).includes(n))) return 0;
  const words = searchWords(query).map(stem);
  const all = searchWords(title);
  const specific = all.filter(w => !GENERIC.has(w));
  const name = (specific.length ? specific : all).map(stem);
  return name.filter(t => words.some(w => sameWord(t, w))).length / Math.max(1, name.length);
}
const sameWord = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a)));

// A study about typhoid can mention malaria and flies, but it is not about malaria.
const studyFits = search => r => {
  const words = searchWords(search).map(stem);
  return searchWords(r.title).some(t => words.some(w => sameWord(stem(t), w)));
};

// WHO has no text search, so the list of its fact sheets is kept for a day and matched by title.
const WHO = 'https://www.who.int/api/hubs/factsheets';
let whoList = null;
function whoFactSheets() {
  if (whoList && Date.now() - whoList.at < 24 * 3_600_000) return whoList.items;
  const items = (async () => {
    const all = [];
    for (let skip = 0; skip < 1000; skip += 100) {
      const { value = [] } = await get(WHO, { params: { sf_culture: 'en', $select: 'Id,Title,ItemDefaultUrl', $orderby: 'Title', $top: 100, $skip: skip } });
      all.push(...value);
      if (value.length < 100) break;
    }
    return all;
  })();
  whoList = { at: Date.now(), items };
  items.catch(() => { whoList = null; });
  return items;
}

async function who({ claim, search }) {
  const [best] = (await whoFactSheets())
    .map(item => ({ item, fit: titleFit(item.Title, `${claim} ${search}`) }))
    .filter(m => m.fit > 0.5)
    .sort((a, b) => b.fit - a.fit);
  if (!best) return [];
  const { item } = best;
  const sheet = await get(`${WHO}(${item.Id})`, { params: { sf_culture: 'en', $select: 'Content' } });
  // The key facts at the top, and the part that fits the claim best.
  return articlePassages(`${claim} ${search}`, plainText(sheet.Content), { keep: PER_SOURCE })
    .map(text => ({ url: `https://www.who.int/news-room/fact-sheets/detail${item.ItemDefaultUrl}`, title: item.Title, text }));
}

async function medlineplus({ claim, search }) {
  return widen(search, async words => {
    const $ = cheerio.load(await get('https://wsearch.nlm.nih.gov/ws/query', { params: { db: 'healthTopics', term: words.join(' '), retmax: 10, tool: 'breakthemachine' }, as: 'text' }), { xml: true });
    // Its search also finds topics that only mention the words.
    const fit = r => titleFit(r.title, `${claim} ${search}`);
    return $('document').toArray().map(d => {
      const part = name => plainText($(d).find(`content[name="${name}"]`).first().text());
      return { url: $(d).attr('url'), title: part('title'), text: excerpt(`${claim} ${search}`, part('FullSummary')) };
    }).filter(r => fit(r) > 0.5).sort((a, b) => fit(b) - fit(a));
  }, 1);
}

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
async function pubmed({ claim, search }) {
  const common = { db: 'pubmed', tool: 'breakthemachine' };
  const ids = await widen(search, async words => {
    const term = `${words.join(' ')} AND hasabstract NOT retracted publication[pt]`;
    const data = await ncbi(() => get(`${EUTILS}/esearch.fcgi`, { params: { ...common, term, retmode: 'json', sort: 'relevance', retmax: PER_SOURCE } }));
    return data.esearchresult?.idlist ?? [];
  });
  if (!ids.length) return [];
  const $ = cheerio.load(await ncbi(() => get(`${EUTILS}/efetch.fcgi`, { params: { ...common, id: ids.join(','), retmode: 'xml' }, as: 'text' })), { xml: true });
  return $('PubmedArticle').toArray().map(a => {
    const text = sel => $(a).find(sel).first().text().replace(/\s+/g, ' ').trim();
    const year = text('JournalIssue PubDate Year');
    const abstract = $(a).find('Article > Abstract > AbstractText').toArray().map(t => $(t).text().trim()).join(' ').replace(/\s+/g, ' ');
    return {
      url: `https://pubmed.ncbi.nlm.nih.gov/${text('MedlineCitation > PMID')}/`,
      title: text('ArticleTitle') + (year ? ` (${year})` : ''),
      text: excerpt(`${claim} ${search}`, abstract, { ending: true }),
    };
  }).filter(studyFits(search));
}

async function europepmc({ claim, search }) {
  return widen(search, async words => {
    const query = `${words.map(w => `TITLE_ABS:${w}`).join(' AND ')} AND HAS_ABSTRACT:y NOT PUB_TYPE:"retracted publication"`;
    const data = await get('https://www.ebi.ac.uk/europepmc/webservices/rest/search', { params: { query, format: 'json', resultType: 'core', pageSize: PER_SOURCE } });
    return (data.resultList?.result ?? []).map(r => ({
      url: `https://europepmc.org/article/${r.source}/${r.id}`,
      // PPR: a study that no other scientist has reviewed yet. The judge and the reader see that.
      title: `${plainText(plainText(r.title))}${r.pubYear ? ` (${r.pubYear})` : ''}${r.source === 'PPR' ? ' (preprint, not peer reviewed)' : ''}`,
      text: excerpt(`${claim} ${search}`, plainText(r.abstractText), { ending: true }),
    })).filter(studyFits(search));
  });
}

// ---------- Research papers: who published what, where and when ----------
async function crossrefPapers({ claim }) {
  const data = await crossref(() => get('https://api.crossref.org/works', {
    params: { 'query.bibliographic': claim.slice(0, 300), rows: 4, select: 'title,author,container-title,publisher,issued,DOI,abstract' },
  }));
  return (data.message?.items ?? [])
    .filter(w => w.title?.[0] && !/^\W*(retracted|withdrawn)/i.test(w.title[0]))
    .map(w => {
      const people = (w.author ?? []).map(a => [a.given, a.family].filter(Boolean).join(' ') || a.name).filter(Boolean);
      const authors = people.slice(0, 6).join(', ') + (people.length > 6 ? ' and others' : '');
      const year = w.issued?.['date-parts']?.[0]?.[0];
      const title = plainText(w.title[0]);
      const record = [
        `"${title}"${authors ? ` by ${authors}` : ''}.`,
        `Published${w['container-title']?.[0] ? ` in ${plainText(w['container-title'][0])}` : ''}${w.publisher ? ` by ${w.publisher}` : ''}${year ? ` in ${year}` : ''}.`,
        w.abstract ? excerpt(claim, plainText(w.abstract).replace(/^abstract\s*/i, ''), { ending: true }) : '',
      ];
      return { url: `https://doi.org/${w.DOI}`, title, text: record.join(' ').trim() };
    });
}

// ---------- Politics and viral claims ----------

// Google's database of published fact-checks. It includes Indian fact-checkers such as
// BOOM, Alt News, Factly and Vishvas News, in English and Hindi.
async function factcheck({ claim, search }) {
  const ask = query => get('https://factchecktools.googleapis.com/v1alpha1/claims:search', {
    params: { query, pageSize: 5 }, headers: { 'X-Goog-Api-Key': config.GOOGLE_FACT_CHECK_KEY },
  });
  let { claims = [] } = await ask(claim.slice(0, 300));
  if (!claims.length && search) ({ claims = [] } = await ask(search));
  const reviews = claims.flatMap(c => (c.claimReview?.[0]?.textualRating && c.text ? [{ said: c, review: c.claimReview[0] }] : []));
  const fits = relevantTo(claim, search);
  return Promise.all(reviews.filter(({ said }) => fits(said.text)).slice(0, PER_SOURCE).map(async ({ said, review }) => {
    const by = review.publisher?.name || review.publisher?.site || 'A fact-checker';
    const rating = `${by} checked this statement: "${said.text}"${said.claimant ? ` (said by ${said.claimant})` : ''}. Rating by ${by}: ${review.textualRating}.`;
    // The rating says that something is false, the article says what is true.
    const article = await safeFetch(review.url).then(p => topPassages(`${claim} ${search}`, extractArticle(p.html).text, { keep: 1 })[0]?.text, () => null);
    return { url: review.url, title: `${by}: ${review.title || said.text}`, text: article ? `${rating} From the article: ${article}` : rating, rating: review.textualRating };
  }));
}

// ---------- The whole web ----------

// Anyone can write anything there, so it is not evidence. Wikipedia was searched before.
const NOT_EVIDENCE = ['wikipedia.org', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'reddit.com', 'quora.com', 'youtube.com', 'tiktok.com', 'pinterest.com', 'medium.com'];
// For politics, official sites and fact-checkers are preferred.
const POLITICS_SITES = [
  'pib.gov.in', 'eci.gov.in', 'sansad.in', 'india.gov.in', 'prsindia.org', 'factly.in', 'boomlive.in', 'altnews.in',
  'un.org', 'ipu.org', 'parliament.uk', 'congress.gov', 'reuters.com', 'apnews.com', 'factcheck.org', 'politifact.com', 'fullfact.org',
];
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isEvidence = url => !NOT_EVIDENCE.some(d => hostOf(url) === d || hostOf(url).endsWith(`.${d}`));

async function tavily({ claim, field }) {
  const { results = [] } = await get('https://api.tavily.com/search', {
    headers: { Authorization: `Bearer ${config.TAVILY_API_KEY}` },
    body: {
      query: claim.slice(0, 400), search_depth: 'basic', max_results: 6, exclude_domains: NOT_EVIDENCE,
      ...(field === 'politics' && { include_domains: POLITICS_SITES, include_domains_mode: 'prefer' }),
    },
  });
  return results.map(r => ({ url: r.url, title: r.title, text: excerpt(claim, plainText(r.content)) }));
}

async function brave({ claim }) {
  const data = await get('https://api.search.brave.com/res/v1/web/search', {
    params: { q: claim.split(/\s+/).slice(0, 60).join(' ').slice(0, 400), count: 10, result_filter: 'web', extra_snippets: true, country: 'ALL' },
    headers: { 'X-Subscription-Token': config.BRAVE_API_KEY, Accept: 'application/json' },
  });
  return (data.web?.results ?? []).map(r => ({ url: r.url, title: plainText(r.title), text: excerpt(claim, plainText([r.description, ...(r.extra_snippets ?? [])].join(' '))) }));
}

// ---------- All of them ----------
// The order is the order in which the passages reach the judge and the reader.
const ALL = [
  { id: 'who', name: 'WHO', for: ['health'], byTitle: true, find: who },
  { id: 'medlineplus', name: 'MedlinePlus', for: ['health'], byTitle: true, find: medlineplus },
  { id: 'pubmed', name: 'PubMed', for: ['health'], find: pubmed },
  { id: 'europepmc', name: 'Europe PMC', for: ['health', 'science'], find: europepmc },
  { id: 'crossref', name: 'Crossref', for: ['science'], find: crossrefPapers },
  { id: 'factcheck', name: 'Google Fact Check', for: ['politics', 'general', 'health'], key: 'GOOGLE_FACT_CHECK_KEY', find: factcheck },
];
// Only one of these is asked for a claim: the next one if the first fails or finds nothing.
const WEB = [
  { id: 'tavily', name: 'Tavily', key: 'TAVILY_API_KEY', find: tavily },
  { id: 'brave', name: 'Brave Search', key: 'BRAVE_API_KEY', find: brave },
];
const ready = s => !s.key || Boolean(config[s.key]);

// For the Settings page: which sources can be used here. Never the keys themselves.
export const sourceStatus = () => [...ALL, ...WEB].map(s => ({ id: s.id, name: s.name, needsKey: s.key ?? null, ready: ready(s) }));

// Search engines always return something. A result has to share two words with the claim, or three if it is long.
function relevantTo(claim, search) {
  const wanted = new Set([...contentWords(claim), ...contentWords(search)].map(stem));
  const need = Math.min(wanted.size > 5 ? 3 : 2, wanted.size);
  return text => new Set([...contentWords(text)].map(stem).filter(w => wanted.has(w))).size >= need;
}

// Asks one source. Returns its usable results, or null if it could not be reached.
async function ask(source, query) {
  try {
    const fits = relevantTo(query.claim, query.search);
    return (await source.find(query))
      .filter(r => r.text && /^https?:\/\//.test(r.url ?? '') && isEvidence(r.url) && (source.byTitle || fits(`${r.title} ${r.text}`)))
      .slice(0, PER_SOURCE)
      .map(r => ({ ...r, source }));
  } catch (err) {
    console.warn(`${source.name} could not be searched: ${err.message}`);
    return null;
  }
}

async function askWeb(query, asked) {
  for (const source of WEB.filter(ready)) {
    const found = await ask(source, query);
    asked.push({ source, found });
    if (found?.length) return;
  }
}

// Asks every source that fits the claim, at the same time. Returns
//   evidence: passages in the same shape as Wikipedia's, at most 8
//   searched: the names of the sources that answered, also those that found nothing
//   failed:   the names of those that could not be reached
export async function findMore(claim, { search = null, topic = null, field = 'general' } = {}) {
  const query = { claim, field, search: search || topic || claim };
  const chosen = ALL.filter(s => s.for.includes(field) && ready(s));
  const asked = await Promise.all(chosen.map(async source => ({ source, found: await ask(source, query) })));
  // Health claims that medical sources cover do not need the open web.
  const enough = field === 'health' && asked.flatMap(a => a.found ?? []).length >= 3;
  if (!enough) await askWeb(query, asked);

  const studies = new Set();
  const lists = asked.map(({ source, found }) => (found ?? []).filter(r => {
    if (!['pubmed', 'europepmc'].includes(source.id)) return true;
    const key = r.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); // both often return the same study
    return !studies.has(key) && studies.add(key);
  }));
  // The best result of every source comes before the second one of any.
  const evidence = Array.from({ length: PER_SOURCE }, (_, i) => lists.flatMap(l => l[i] ?? [])).flat().slice(0, MAX_PASSAGES);
  return {
    evidence: evidence.map((r, i) => ({
      id: `m${i + 1}`, kind: r.source.id, from: r.source.name, url: r.url, title: r.title.slice(0, 300), snippet: r.text,
      rating: r.rating, retrievedAt: new Date().toISOString(),
    })),
    searched: asked.filter(a => a.found).map(a => a.source.name),
    failed: asked.filter(a => !a.found).map(a => a.source.name),
  };
}
