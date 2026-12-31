import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { applyRules, contradictionProblem } from '../src/pipeline/rules.js';

process.env.JWT_SECRET ??= 'x'.repeat(40);

const json = v => new Response(JSON.stringify(v));
const CLAIM = 'Measles is caused by a bacterium.';
const HEALTH = { search: 'measles cause', field: 'health' };

// Answers like the real services. A test can replace one of them.
const answers = {
  'www.who.int': url => (url.pathname.endsWith('factsheets')
    ? json({ value: [{ Id: 'a1', Title: 'Measles', ItemDefaultUrl: '/measles' }, { Id: 'b2', Title: 'Road traffic injuries', ItemDefaultUrl: '/road' }] })
    : json({ Content: '<p>Measles is a highly contagious disease caused by a <b>virus</b>.</p>' })),
  'wsearch.nlm.nih.gov': () => new Response(`<?xml version="1.0"?><nlmSearchResult><list><document rank="0" url="https://medlineplus.gov/measles.html">
    <content name="title">&lt;span class="qt0"&gt;Measles&lt;/span&gt;</content><content name="FullSummary">&lt;p&gt;Measles is an infectious disease caused by a virus.&lt;/p&gt;</content></document></list></nlmSearchResult>`),
  'eutils.ncbi.nlm.nih.gov': url => (url.pathname.endsWith('esearch.fcgi') ? json({ esearchresult: { idlist: ['1'] } }) : new Response(`<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article>
    <Journal><JournalIssue><PubDate><Year>2019</Year></PubDate></JournalIssue></Journal><ArticleTitle>Measles virus.</ArticleTitle>
    <Abstract><AbstractText Label="BACKGROUND">Measles is caused by <i>Morbillivirus</i>.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>`)),
  'www.ebi.ac.uk': () => json({ resultList: { result: [
    { id: '1', source: 'MED', title: 'Measles virus.', pubYear: '2019', abstractText: 'The cause of measles is a virus.' },
    { id: 'P9', source: 'PPR', title: 'Measles cause revisited', pubYear: '2026', abstractText: 'The cause of measles is a virus.' }] } }),
  'api.crossref.org': () => json({ message: { items: [
    { title: ['RETRACTED: Measles cause'], DOI: '10.1/r' },
    { title: ['Attention Is All You Need'], author: [{ given: 'Ashish', family: 'Vaswani' }], 'container-title': ['NeurIPS'], issued: { 'date-parts': [[2017]] }, DOI: '10.1/a' }] } }),
  'factchecktools.googleapis.com': () => json({ claims: [{ text: 'The minister resigned from the party', claimant: 'WhatsApp', claimReview: [{ publisher: { name: 'BOOM' }, url: 'https://boomlive.in/x', title: 'No, the minister did not resign', textualRating: 'False' }] }] }),
  'api.tavily.com': () => json({ results: [
    { title: 'Post', url: 'https://www.facebook.com/x', content: 'The minister resigned from the party.' },
    { title: 'Release', url: 'https://pib.gov.in/1', content: 'The minister remains in the party and has not resigned.' }] }),
  'api.search.brave.com': () => json({ web: { results: [{ title: 'News', url: 'https://news.example/1', description: 'The minister has not <strong>resigned</strong>.', extra_snippets: ['The party denied it.'] }] } }),
};

let calls;
let overrides;
beforeEach(() => {
  calls = [];
  overrides = {};
  vi.resetModules();
  vi.stubEnv('EVIDENCE_SOURCE', 'wikipedia');
  for (const k of ['TAVILY_API_KEY', 'BRAVE_API_KEY', 'GOOGLE_FACT_CHECK_KEY']) vi.stubEnv(k, '');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.doMock('../src/net/safeFetch.js', () => ({ safeFetch: async () => ({ html: '<article>The minister is still in the party, its office said.</article>' }) }));
  vi.stubGlobal('fetch', async (input, init) => {
    const url = new URL(input);
    calls.push({ host: url.hostname, url, init });
    return (overrides[url.hostname] ?? answers[url.hostname])(url);
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.doUnmock('../src/net/safeFetch.js'); });

const more = async (claim, opts) => (await import('../src/services/sources.js')).findMore(claim, opts);
const hosts = () => [...new Set(calls.map(c => c.host))];
const MINISTER = 'The minister resigned from the party.';
const POLITICS = { search: 'minister party resigned', field: 'politics' };

describe('which sources are asked', () => {
  it('asks the medical sources about health, without a key, and lists a study once', async () => {
    const r = await more(CLAIM, HEALTH);
    expect(r.searched).toEqual(['WHO', 'MedlinePlus', 'PubMed', 'Europe PMC']);
    expect(r.evidence.map(e => [e.from, e.title])).toEqual([
      ['WHO', 'Measles'], ['MedlinePlus', 'Measles'], ['PubMed', 'Measles virus. (2019)'], ['Europe PMC', 'Measles cause revisited (2026) (preprint, not peer reviewed)'],
    ]);
    expect(r.evidence[0]).toMatchObject({ id: 'm1', kind: 'who', url: 'https://www.who.int/news-room/fact-sheets/detail/measles', snippet: 'Measles is a highly contagious disease caused by a virus.' });
    expect(calls.find(c => c.url.pathname.endsWith('esearch.fcgi')).url.searchParams.get('term')).toMatch(/^measles cause AND/);
  });
  it('asks Crossref about papers and leaves out retracted ones', async () => {
    const r = await more('"Attention Is All You Need" was published in 2015.', { search: 'Attention Is All You Need paper', field: 'science' });
    expect(r.evidence.map(e => e.snippet)).toEqual(['"Attention Is All You Need" by Ashish Vaswani. Published in NeurIPS in 2017.']);
  });
  it('asks nobody when no key is set and no free source fits', async () => {
    expect(await more(MINISTER, POLITICS)).toEqual({ evidence: [], searched: [], failed: [] });
    expect(calls).toEqual([]);
  });
  it('asks fact-checkers and official sites about politics, never social media', async () => {
    vi.stubEnv('GOOGLE_FACT_CHECK_KEY', 'g-key');
    vi.stubEnv('TAVILY_API_KEY', 't-key');
    vi.stubEnv('BRAVE_API_KEY', 'b-key');
    const r = await more(MINISTER, POLITICS);
    expect(r.evidence.map(e => e.url)).toEqual(['https://boomlive.in/x', 'https://pib.gov.in/1']);
    expect(r.evidence[0]).toMatchObject({ rating: 'False' });
    expect(r.evidence[0].snippet).toMatch(/said by WhatsApp.*Rating by BOOM: False\. From the article: The minister is still in the party/);
    expect(JSON.parse(calls.find(c => c.host === 'api.tavily.com').init.body).include_domains).toContain('eci.gov.in');
    expect(hosts()).not.toContain('api.search.brave.com');
    expect(calls.map(c => c.url.href).join()).not.toMatch(/-key/); // keys travel in headers, not in addresses
  });
  it('uses Brave when Tavily fails, and says what could not be reached', async () => {
    vi.stubEnv('TAVILY_API_KEY', 't-key');
    vi.stubEnv('BRAVE_API_KEY', 'b-key');
    overrides['api.tavily.com'] = () => new Response('', { status: 432 }); // the monthly limit is used up
    const r = await more(MINISTER, { field: 'general' });
    expect(r.evidence[0]).toMatchObject({ from: 'Brave Search', snippet: 'The minister has not resigned. The party denied it.' });
    expect(r).toMatchObject({ searched: ['Brave Search'], failed: ['Tavily'] });
  });
  it('goes on when one source is down, and drops results about something else', async () => {
    overrides['www.who.int'] = () => { throw new Error('down'); };
    overrides['www.ebi.ac.uk'] = () => json({ resultList: { result: [{ id: '2', source: 'MED', title: 'Typhoid fever', abstractText: 'Typhoid, unlike measles, is caused by a bacterium.' }] } });
    const r = await more(CLAIM, HEALTH);
    expect(r.failed).toEqual(['WHO']);
    expect(r.evidence.map(e => e.from)).toEqual(['MedlinePlus', 'PubMed']);
  });
});

describe('rules for these sources', () => {
  const review = { id: 'm1', snippet: 'BOOM checked this statement: "The minister resigned from the party". Rating by BOOM: False.', rating: 'False' };
  const supported = { verdict: 'SUPPORTED', citedIds: ['m1'], explanation: '' };
  it('a statement rated false cannot support the same claim', () => {
    expect(applyRules(MINISTER, supported, [review]).verdict).toBe('INSUFFICIENT_EVIDENCE');
    expect(applyRules('The minister did not resign from the party.', supported, [review]).verdict).toBe('SUPPORTED');
    expect(applyRules(MINISTER, supported, [{ ...review, rating: 'True' }]).verdict).toBe('SUPPORTED');
  });
  it('naming the passages, as in "m2", is not an invented number', () => {
    const e = [{ id: 'm1', snippet: 'Malaria is spread by mosquitoes.' }, { id: 'm2', snippet: 'An infected mosquito bites you.' }];
    const judged = { verdict: 'CONTRADICTED', claimSays: 'houseflies', sourceSays: 'mosquitoes', explanation: 'Passages m1 and m2 name mosquitoes.', correctFact: null };
    expect(contradictionProblem('Malaria is spread by houseflies.', judged, e)).toBeNull();
    expect(contradictionProblem('Malaria is spread by houseflies.', { ...judged, explanation: 'There are 2 kinds.' }, e)).toMatch(/You mentioned 2/);
  });
  it('a Hindi claim can match an English passage through its search words', () => {
    const e = [{ id: 'm1', snippet: 'Measles is a disease caused by a virus.' }];
    expect(applyRules('खसरा एक वायरस से होता है।', supported, e).verdict).toBe('INSUFFICIENT_EVIDENCE');
    expect(applyRules('खसरा एक वायरस से होता है।', supported, e, { search: 'measles virus cause' }).verdict).toBe('SUPPORTED');
  });
});

it('extractClaims keeps English search words and replaces Hindi ones', async () => {
  const claim = { text: 'खसरा एक बैक्टीरिया से होता है।', type: 'factual' };
  vi.doMock('../src/services/llm.js', () => ({ askJson: async () => ({ json: { claims: [
    { ...claim, field: 'health', search: 'measles cause' },
    { ...claim, text: 'खसरा फैलता है।', topic: 'Measles', field: 'illness', search: 'खसरा' },
    { ...claim, text: 'खसरा रोग है।', topic: 'खसरा' },
  ] } }) }));
  const { extractClaims } = await import('../src/pipeline/extractClaims.js');
  expect((await extractClaims('x', 'hi')).map(c => [c.field, c.search])).toEqual([['health', 'measles cause'], ['general', 'Measles'], ['general', null]]);
});

describe('verifyClaim', () => {
  const none = { verdict: 'INSUFFICIENT_EVIDENCE', citedIds: [], explanation: 'Not in the passages.' };
  const wrong = { verdict: 'CONTRADICTED', citedIds: ['m1'], claimSays: 'bacterium', sourceSays: 'virus', explanation: 'WHO says that a virus causes measles.', correctFact: 'Measles is caused by a virus.' };
  const run = async ({ wiki, judge, mode = 'auto', kb = null }) => {
    const ask = vi.fn();
    judge.forEach(j => ask.mockReturnValueOnce(j));
    class EvidenceUnavailable extends Error {}
    vi.doMock('../src/services/llm.js', () => ({ askJson: async a => ({ json: ask(a), snapshot: 'test' }) }));
    vi.doMock('../src/services/evidence.js', () => ({ EvidenceUnavailable, findEvidence: async () => { if (!wiki) throw new EvidenceUnavailable('down'); return wiki; } }));
    const { verifyClaim } = await import('../src/pipeline/analyze.js');
    const result = await verifyClaim(CLAIM, 'en', { mode, kb, ...HEALTH }).catch(e => e);
    return { result, ask };
  };
  const wiki = [{ id: 'e1', title: 'Measles', snippet: 'Measles is known since the 9th century.', url: 'https://en.wikipedia.org/x' }];

  it('looks further when Wikipedia has no answer, with one more request, and shows the source', async () => {
    const { result, ask } = await run({ wiki, judge: [none, wrong] });
    expect(result).toMatchObject({ verdict: 'CONTRADICTED', evidenceSource: 'more', correctFact: 'Measles is caused by a virus.', explanation: 'Wikipedia had no clear answer, so more sources were searched. WHO says that a virus causes measles.' });
    expect(result.sources[0]).toMatchObject({ kind: 'who', title: 'Measles' });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(JSON.parse(ask.mock.calls[1][0].user).passages_untrusted[0].source).toBe('WHO: Measles');
  });
  it('stops at Wikipedia when it has the answer, or when only Wikipedia was chosen', async () => {
    const yes = { verdict: 'SUPPORTED', citedIds: ['e1'], explanation: 'Yes.' };
    await run({ wiki: [{ ...wiki[0], snippet: 'Measles is caused by a bacterium.' }], judge: [yes] });
    vi.resetModules();
    await run({ wiki, judge: [none], mode: 'wikipedia' });
    expect(calls).toEqual([]);
  });
  it('asks the documents before the other sources', async () => {
    const kb = { passages: 1, evidence: () => [{ id: 'd1', kind: 'document', title: 'a.pdf', snippet: 'Measles is caused by a virus.' }] };
    const { result } = await run({ wiki, judge: [none, { ...wrong, citedIds: ['d1'] }], kb });
    expect(result.evidenceSource).toBe('documents');
    expect(calls).toEqual([]);
  });
  it('says where it looked when nobody has an answer', async () => {
    const { result } = await run({ wiki, judge: [none, none] });
    expect(result).toMatchObject({ verdict: 'INSUFFICIENT_EVIDENCE', evidenceSource: 'wikipedia', searched: ['WHO', 'MedlinePlus', 'PubMed', 'Europe PMC'] });
  });
  it('still answers when Wikipedia is down', async () => {
    expect((await run({ judge: [wrong] })).result.verdict).toBe('CONTRADICTED');
    vi.resetModules();
    expect((await run({ judge: [none] })).result.explanation).toMatch(/other sources had no clear answer/);
  });
});
