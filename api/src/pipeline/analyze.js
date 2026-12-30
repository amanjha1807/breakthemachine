import { extractClaims } from './extractClaims.js';
import { findEvidence, EvidenceUnavailable } from '../services/evidence.js';
import { judgeClaim } from './judge.js';
import { applyRules, groundedCorrectFact } from './rules.js';
import { mapLimit } from '../util/mapLimit.js';

const MAX_FACTUAL_CLAIMS = 15; // bounds cost per check

const INSUFFICIENT = 'INSUFFICIENT_EVIDENCE';

// Judge the claim against one set of passages, then apply the safety rules.
async function grade(claimText, evidence, source, replyLang) {
  const judged = await judgeClaim(claimText, evidence, replyLang);
  const final = applyRules(claimText, judged, evidence);
  const cited = evidence.filter(e => final.citedIds.includes(e.id));
  return {
    verdict: final.verdict,
    explanation: final.explanation,
    correctFact: groundedCorrectFact(claimText, final, evidence),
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
//   mode 'auto':      Wikipedia first; if it has no decisive answer or cannot be
//                     reached, the user's documents are searched instead.
export async function verifyClaim(claimText, lang = 'en', { mode = 'wikipedia', kb = null, topic = null, replyLang = 'en' } = {}) {
  const fromDocs = () => grade(claimText, kb ? kb.evidence(claimText) : [], 'documents', replyLang);
  const fromWiki = async () => grade(claimText, await findEvidence(claimText, { lang, topic }), 'wikipedia', replyLang);

  if (mode === 'documents') {
    const r = await fromDocs();
    if (r.verdict === INSUFFICIENT && !r.sources.length && !kb?.passages) r.explanation = 'Your knowledge base is empty. Add documents first.';
    else if (r.verdict === INSUFFICIENT && r.explanation.startsWith('No sources')) r.explanation = 'None of your documents discuss this claim.';
    return r;
  }
  if (mode !== 'auto' || !kb?.passages) return fromWiki();

  let wiki = null;
  let wikiError = null;
  try {
    wiki = await fromWiki();
    if (wiki.verdict !== INSUFFICIENT) return wiki;
  } catch (err) {
    if (!(err instanceof EvidenceUnavailable)) throw err;
    wikiError = err;
  }
  const docs = await fromDocs();
  if (docs.verdict !== INSUFFICIENT) {
    docs.explanation = `${wikiError ? 'Wikipedia could not be reached' : 'Wikipedia had no clear answer'}, so your documents were used. ${docs.explanation}`.trim();
    return docs;
  }
  if (wiki) return wiki;
  // Wikipedia was down and the documents do not cover the claim either.
  return { ...docs, explanation: 'Wikipedia could not be reached and none of your documents discuss this claim.' };
}

// Turns raw text into verified claims. Writes nothing to the database.
export async function analyzeText(text, lang = 'en', { mode = 'wikipedia', kb = null, replyLang = 'en' } = {}) {
  const claims = await extractClaims(text, lang);
  let budget = MAX_FACTUAL_CLAIMS;
  const plan = claims.map(c => ({ claim: c, run: c.type === 'factual' && budget-- > 0 }));

  // Four at a time: fast, and still polite to Wikipedia.
  const results = await mapLimit(plan, 4, async ({ claim, run }) => {
    if (claim.type !== 'factual') {
      return { ...claim, verdict: 'NOT_CHECKABLE', explanation: 'This is an opinion, a prediction or too vague to check.', sources: [] };
    }
    if (!run) {
      return { ...claim, verdict: 'INSUFFICIENT_EVIDENCE', explanation: 'Not checked: limit of 15 claims per check reached.', sources: [] };
    }
    try {
      return { ...claim, ...(await verifyClaim(claim.text, lang, { mode, kb, topic: claim.topic, replyLang })) };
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

