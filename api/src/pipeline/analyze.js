import { extractClaims } from './extractClaims.js';
import { findEvidence, EvidenceUnavailable } from '../services/evidence.js';
import { findMore } from '../services/sources.js';
import { judgeClaim, findCorrectFact } from './judge.js';
import { applyRules, citeNumbers, groundedCorrectFact } from './rules.js';
import { mapLimit } from '../util/mapLimit.js';
import { config } from '../config.js';

const MAX_FACTUAL_CLAIMS = 15; // bounds cost per check

const INSUFFICIENT = 'INSUFFICIENT_EVIDENCE';

// The passages that prove a claim wrong do not always say what is right: the article "Sun"
// does not say that the Earth orbits the Sun. Then the article that does is looked up.
// This is an extra: if it fails for any reason, the verdict stays and no fact is shown.
async function lookUpFact(claimText, result, lang) {
  if (result.verdict !== 'CONTRADICTED' || !result.factTopic) return null;
  try {
    const evidence = await findEvidence(`${result.factTopic} ${claimText}`, { lang, topic: result.factTopic });
    if (!evidence.length) return null;
    const { correctFact, citedIds } = await findCorrectFact(claimText, result.claimSays, evidence);
    const fact = groundedCorrectFact(claimText, { ...result, correctFact, citedIds }, evidence);
    return fact && { fact, cited: evidence.filter(e => citedIds.includes(e.id)) };
  } catch (err) {
    console.warn('Could not look up the correct fact:', err.message);
    return null;
  }
}

// Judge the claim against one set of passages, then apply the safety rules.
async function grade(claimText, evidence, source, replyLang, lang, search = null) {
  const judged = await judgeClaim(claimText, evidence, replyLang);
  const final = applyRules(claimText, judged, evidence, { search });
  const citedIds = final.verdict === INSUFFICIENT ? final.citedIds : citeNumbers(final, evidence);
  const cited = evidence.filter(e => citedIds.includes(e.id));
  let correctFact = groundedCorrectFact(claimText, { ...final, citedIds }, evidence);
  if (!correctFact && source === 'wikipedia') {
    const found = await lookUpFact(claimText, final, lang);
    if (found) {
      correctFact = found.fact;
      // The source of the fact comes first, because the fact is what people read first.
      const isNew = e => !found.cited.some(f => f.url === e.url && f.snippet === e.snippet);
      cited.splice(0, cited.length, ...found.cited, ...cited.filter(isNew));
    }
  }
  return {
    verdict: final.verdict,
    explanation: final.explanation,
    correctFact,
    evidenceSource: source,
    sources: cited.map(({ kind, url, title, snippet, retrievedAt, docId, page }) => ({
      kind: kind ?? 'wikipedia', url: url ?? null, title, snippet, retrievedAt, docId: docId ?? null, page: page ?? null,
    })),
    judgeSnapshot: judged.snapshot,
  };
}

// Verifies one factual claim.
//   mode 'wikipedia': Wikipedia only.
//   mode 'documents': the user's own knowledge base only (RAG).
//   mode 'auto':      Wikipedia first. If it has no decisive answer or cannot be reached,
//                     the user's documents, then the other sources (services/sources.js).
//                     Each step is one more request to the judge, so it stops at the first answer.
// field and search come from extractClaims and tell the other sources what to look for.
export async function verifyClaim(claimText, lang = 'en', { mode = 'wikipedia', kb = null, topic = null, field = 'general', search = null, replyLang = 'en' } = {}) {
  const fromDocs = () => grade(claimText, kb ? kb.evidence(claimText) : [], 'documents', replyLang);
  const fromWiki = async () => grade(claimText, await findEvidence(claimText, { lang, topic }), 'wikipedia', replyLang, lang);

  if (mode === 'documents') {
    const r = await fromDocs();
    if (r.verdict === INSUFFICIENT && !r.sources.length && !kb?.passages) r.explanation = 'Your knowledge base is empty. Add documents first.';
    else if (r.verdict === INSUFFICIENT && r.explanation.startsWith('No sources')) r.explanation = 'None of your documents discuss this claim.';
    return r;
  }
  if (mode !== 'auto') return fromWiki();

  let wiki = null;
  let wikiError = null;
  try {
    wiki = await fromWiki();
    if (wiki.verdict !== INSUFFICIENT) return wiki;
  } catch (err) {
    if (!(err instanceof EvidenceUnavailable)) throw err;
    wikiError = err;
  }
  const why = wikiError ? 'Wikipedia could not be reached' : 'Wikipedia had no clear answer';

  let docs = null;
  if (kb?.passages) {
    docs = await fromDocs();
    if (docs.verdict !== INSUFFICIENT) {
      docs.explanation = `${why}, so your documents were used. ${docs.explanation}`.trim();
      return docs;
    }
  }

  // The offline demo must not use the internet.
  const more = config.EVIDENCE_SOURCE === 'offline' ? null : await findMore(claimText, { search, topic, field });
  const looked = more && { searched: more.searched, notReached: more.failed };
  if (more?.evidence.length) {
    const r = await grade(claimText, more.evidence, 'more', replyLang, lang, search);
    if (r.verdict !== INSUFFICIENT) return { ...r, ...looked, explanation: `${why}, so more sources were searched. ${r.explanation}`.trim() };
  }

  if (wiki) return { ...wiki, ...looked };
  if (more?.searched.length) return { verdict: INSUFFICIENT, explanation: 'Wikipedia could not be reached and the other sources had no clear answer.', correctFact: null, evidenceSource: 'more', sources: [], ...looked };
  if (docs) return { ...docs, ...looked, explanation: 'Wikipedia could not be reached and none of your documents discuss this claim.' };
  throw wikiError;
}

// Turns raw text into verified claims. Writes nothing to the database.
export async function analyzeText(text, lang = 'en', { mode = 'wikipedia', kb = null, replyLang = 'en' } = {}) {
  const claims = await extractClaims(text, lang);
  let budget = MAX_FACTUAL_CLAIMS;
  const plan = claims.map(c => ({ claim: c, run: c.type === 'factual' && budget-- > 0 }));

  // Four at a time: fast, and still polite to Wikipedia.
  const results = await mapLimit(plan, 4, async ({ claim, run }) => {
    if (claim.type !== 'factual') {
      return { ...claim, verdict: 'NOT_CHECKABLE', explanation: 'No fact to look up in this line, so it was not searched.', sources: [] };
    }
    if (!run) {
      return { ...claim, verdict: 'INSUFFICIENT_EVIDENCE', explanation: 'Not checked: limit of 15 claims per check reached.', sources: [] };
    }
    try {
      return { ...claim, ...(await verifyClaim(claim.text, lang, { mode, kb, topic: claim.topic, field: claim.field, search: claim.search, replyLang })) };
    } catch (err) {
      if (!(err instanceof EvidenceUnavailable)) throw err;
      // Said plainly instead of guessing: this claim was not checked.
      return { ...claim, verdict: 'INSUFFICIENT_EVIDENCE', explanation: `Not checked: ${err.message}. Try again later.`, sources: [], evidenceError: true };
    }
  });

  // If the evidence source failed for every claim, fail the job so it is retried.
  const tried = results.filter(r => r.type === 'factual' && r.explanation && !r.explanation.startsWith('Not checked: limit'));
  if (tried.length && tried.every(r => r.evidenceError)) {
    throw new Error('The evidence source could not be reached for any claim.');
  }
  return results;
}

