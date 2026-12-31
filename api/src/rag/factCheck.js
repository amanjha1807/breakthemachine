import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { ANSWER_PROMPT, REWRITE_PROMPT } from '../prompts.js';
import { languageOf } from '../guide/language.js';
import { findCorrectFact, judgeClaim } from '../pipeline/judge.js';
import { applyRules, citeNumbers, groundedCorrectFact } from '../pipeline/rules.js';
import { namesIn, numbersIn, stem, terms } from '../util/text.js';
import { similarity } from './vectors.js';

// Checks one fact, or answers one question, with the user's own documents only:
//   1. the AI rewrites it for the search: short forms in full, spelling, other languages.
//      A text that is too vague to check stops here
//   2. hybrid search finds the passages that are about it (no AI)
//   3. the AI compares the fact with those passages, and nothing else
//   4. plain code checks the AI's answer against the passages (pipeline/rules.js)
// If the documents do not cover it, the result says so instead of guessing.

// 'en', 'hi' or 'hinglish'. Mixed text counts as the script that most of it is in.
export function textLanguage(text) {
  const hindi = (text.match(/[\u0900-\u097F]/g) ?? []).length;
  if (hindi > (text.match(/[a-z]/gi) ?? []).length) return 'hi';
  return languageOf(text.replace(/[\u0900-\u097F]/g, '')) ?? 'en';
}

const ASKS = /^(?:what|how|who|whose|which|is|are|do|does|did|can|kya|kitn[aei]|kaun|kab|kahan|kaise)\b|(?<!\p{L})(?:क्या|कितन[ाीे]|कौन|कब|कहाँ|कहां|कैसे|kitn[aei]|kaun|kab|kahan)(?![\p{L}\p{M}])/iu;
export const isQuestion = text => /\?\s*$/.test(text) || ASKS.test(text.trim());

const version = z.string().trim().min(2).max(1500).nullable().catch(null);
const Rewrite = z.object({ type: z.enum(['fact', 'question', 'topic', 'vague']).catch('fact'), same: version, en: version, hi: version });

const SMALL = /^(?:of|the|and|for|in|to|on)$/i;
const NEGATIVE = /(?<![\p{L}\p{M}])(?:not|no|never|cannot|without|nahi|nahin|bina|नहीं|बिना)(?![\p{L}\p{M}])|n['’]t\b/iu;

// A rewrite must still say what the user said, also when that is wrong: "PM" may become
// "Prime Minister" but not "President", and 30 may not become 24.
export function sameClaim(text, rewritten) {
  if (numbersIn(rewritten).sort().join() !== numbersIn(text).sort().join()) return false;
  if (NEGATIVE.test(rewritten) !== NEGATIVE.test(text)) return false; // "is not" may not become "is"
  if (textLanguage(rewritten) === 'hi') return true; // short forms look different in Hindi
  // "RBI" is "Reserve Bank of India", and "WFH" is "work from home": with or without small words.
  const words = rewritten.match(/[\p{L}\p{N}'’]+/gu) ?? [];
  const initials = [words, words.filter(w => !SMALL.test(w))].map(list => list.map(w => w[0]).join('').toUpperCase()).join(' ');
  const shortForms = text === text.toUpperCase() ? [] : text.match(/\b[A-Z]{2,5}\b/g) ?? [];
  return shortForms.every(s => new RegExp(`\\b${s}\\b`).test(rewritten) || initials.includes(s));
}

// At most two letters added, dropped or changed: "presidnt" is "president".
function nearlySame(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row.at(-1) <= (Math.min(a.length, b.length) < 7 ? 1 : 2);
}

// Is the rewrite word for word the same fact, apart from spelling and short forms written
// in full? Only then may it be judged in place of what the user wrote. `sameClaim` alone
// would let "The Prime Minister is ..." become "The President is ...".
export function sameWords(text, rewritten) {
  if (!sameClaim(text, rewritten)) return false;
  const shortForms = text.match(/\b[A-Z]{2,5}\b/g) ?? [];
  const inFull = new Set(shortForms.flatMap(s => {
    const words = rewritten.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? [];
    const big = words.filter(w => !SMALL.test(w));
    const at = big.map(w => w[0]).join('').indexOf(s.toLowerCase());
    return at < 0 ? [] : [...big.slice(at, at + s.length), s.toLowerCase()];
  }));
  const before = terms(text).filter(w => !SMALL.test(w) && !inFull.has(w));
  const after = terms(rewritten).filter(w => !SMALL.test(w) && !inFull.has(w));
  const covered = (list, by) => list.every(w => by.some(x => stem(x) === stem(w) || nearlySame(x, w)));
  return covered(before, after) && covered(after, before);
}

// { type, same, other }: `same` is the text in clear words, `other` holds the versions in
// the other languages of the documents. One AI request, before the search.
async function rewrite(text, kb) {
  try {
    const { json } = await askJson({ system: REWRITE_PROMPT, user: JSON.stringify({ text_untrusted: text }) });
    const all = Rewrite.parse(json);
    const lang = textLanguage(text);
    const keep = l => (all[l] && sameClaim(text, all[l]) ? all[l] : null);
    const others = [...new Set(kb.texts().map(textLanguage))].filter(l => l !== lang && l !== 'hinglish' && keep(l));
    return { type: all.type, same: keep('same'), other: Object.fromEntries(others.map(l => [l, all[l]])) };
  } catch (err) {
    console.warn('Could not rewrite the fact:', err.message);
    return { type: 'fact', same: null, other: {} }; // the search still works with the text as it is
  }
}

const Answer = z.object({ answer: z.string().trim().max(800).nullable().catch(null), citedIds: z.array(z.string()).max(5).default([]) });
const nothing = explanation => ({ verdict: 'INSUFFICIENT_EVIDENCE', explanation, correctFact: null, answer: null, citedIds: [] });

async function answerQuestion(question, evidence) {
  const { json, snapshot } = await askJson({
    system: ANSWER_PROMPT,
    user: JSON.stringify({ question, passages_untrusted: evidence.map(e => ({ id: e.id, source: e.title, text: e.snippet })) }),
  });
  const parsed = Answer.safeParse(json);
  const cited = parsed.success ? evidence.filter(e => parsed.data.citedIds.includes(e.id)) : [];
  if (!parsed.data?.answer || !cited.length) return { ...nothing('Your documents do not answer this question.'), snapshot };

  // Numbers, and names in the same script, must come from the passages. The AI sometimes
  // cites the wrong passage for a right answer: then the one that proves it is shown.
  const { answer } = parsed.data;
  const proves = passages => {
    const source = [question, ...passages.flatMap(e => [e.title, e.snippet])].join('\n');
    const words = new Set(terms(source));
    const names = textLanguage(source) === textLanguage(answer) ? namesIn(answer.replace(/(^|[.!?]\s+)\S+/g, '$1')) : [];
    return numbersIn(answer).every(n => numbersIn(source).includes(n)) && names.every(w => words.has(w));
  };
  const proof = [cited, ...evidence.map(e => [e])].find(proves);
  if (!proof) return { ...nothing('Answer withheld: it contained something that is not in your documents.'), snapshot };
  return { verdict: 'ANSWERED', explanation: '', correctFact: null, answer, citedIds: proof.map(e => e.id), snapshot };
}

// The whole sentence of a cited passage that contains `words`, copied as it is.
function quoted(words, cited) {
  const flat = s => s.toLowerCase().replace(/\s+/g, ' ').replace(/[.।\s]+$/, '').trim();
  const part = flat(words ?? '');
  if (part.length < 3) return null;
  return cited.flatMap(e => e.snippet.split(/\n|(?<=[.!?।])\s+/)).find(s => flat(s).includes(part)) ?? null;
}

// Why a "true" deserves a second look, or null.
function supportProblem(claim, judged, final, evidence) {
  // The number of the fact is in no passage. Often the document gives another number.
  if (final.explanation.startsWith('The source does not contain the number')) return `${final.explanation} If a passage gives a different value, the verdict is CONTRADICTED.`;
  // "True, because X is not Y", though neither the fact nor its passages deny anything.
  const cited = evidence.filter(e => judged.citedIds.includes(e.id)).map(e => e.snippet).join('\n');
  if (NEGATIVE.test(judged.explanation) && !NEGATIVE.test(claim) && !NEGATIVE.test(cited)) return 'But your explanation denies the claim. If a passage gives another name, person, place or value than the claim, the verdict is CONTRADICTED.';
  return null;
}

async function checkStatement(claim, evidence, replyLang) {
  let judged = await judgeClaim(claim, evidence, replyLang);
  let final = applyRules(claim, judged, evidence);
  const doubt = judged.verdict === 'SUPPORTED' && supportProblem(claim, judged, final, evidence);
  if (doubt) {
    // "True", but something does not fit. The AI reads it once more, knowing what.
    judged = await judgeClaim(claim, evidence, replyLang, `You said SUPPORTED. ${doubt}`);
    final = applyRules(claim, judged, evidence);
  }
  const base = { verdict: final.verdict, explanation: final.explanation, answer: null, snapshot: judged.snapshot };
  if (final.verdict !== 'CONTRADICTED') return { ...base, correctFact: null, citedIds: final.verdict === 'SUPPORTED' ? citeNumbers(final, evidence) : [] };

  const citedIds = citeNumbers(final, evidence);
  const grounded = more => groundedCorrectFact(claim, { ...final, citedIds, ...more }, evidence, { sameMeaning: (x, y) => similarity(x, y) >= 0.4 });
  // No usable correction: quote the sentence of the document that the AI pointed at.
  let correctFact = grounded() ?? grounded({ correctFact: quoted(final.sourceSays, evidence.filter(e => citedIds.includes(e.id))) });
  if (!correctFact) {
    // The verdict stands, so ask for the right fact alone.
    try {
      const second = await findCorrectFact(claim, final.claimSays, evidence);
      correctFact = grounded(second);
      if (correctFact) citedIds.unshift(...second.citedIds.filter(id => !citedIds.includes(id)));
    } catch (err) {
      console.warn('Could not find the correct fact:', err.message);
    }
  }
  // "Wrong" needs something in the document that says otherwise. Not mentioning a thing is
  // not the same as denying it.
  if (!correctFact) {
    const words = new Set(terms(evidence.filter(e => citedIds.includes(e.id)).map(e => e.snippet).join('\n')));
    const said = terms(final.sourceSays);
    if (said.filter(w => words.has(w)).length < said.length / 2) return { ...nothing('The cited passage does not clearly discuss this claim.'), snapshot: judged.snapshot };
  }
  return { ...base, correctFact, citedIds };
}

// The rewritten text, if it says more than the original with another capital or full stop.
function readAs(text, rewritten) {
  const plain = s => (s ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  return plain(rewritten) && plain(rewritten) !== plain(text) ? rewritten : null;
}

export async function checkFact(text, kb, { replyLang = 'en' } = {}) {
  const { type, same, other } = await rewrite(text, kb);
  // The AI sometimes calls a short fact a topic. A fact must stay a fact, so a text without
  // a question word counts as a question only if the rewrite is one, or it is just a few words.
  const question = isQuestion(text) || (['question', 'topic'].includes(type) && (isQuestion(same ?? '') || text.trim().split(/\s+/).length <= 3));
  const evidence = type === 'vague' ? [] : kb.evidence([...new Set([text, same, ...Object.values(other)].filter(Boolean))]);
  // A rewrite must never turn a wrong fact into a true one. So a fact is judged as it was
  // rewritten only if the words are the same; otherwise the rewrite just helps to find
  // passages. If the best passage is in another language, the translation is compared with it.
  const own = same && (question || sameWords(text, same)) ? same : text;
  const compared = (!question && evidence.length && other[textLanguage(evidence[0].snippet)]) || own;

  let result;
  if (type === 'vague') result = nothing('This is too vague to check. Say who or what it is about.');
  else if (!evidence.length) result = nothing('None of your documents discuss this.');
  else if (question) result = await answerQuestion(compared, evidence);
  else result = await checkStatement(compared, evidence, replyLang);

  const { citedIds, snapshot, ...rest } = result;
  // "d1" is only a name inside the request; the reader does not know it.
  rest.explanation = rest.explanation.replace(/\b(?:(?:the )?(?:passage|document) )?d[1-9]\b/g, 'the passage');
  return {
    kind: question ? 'question' : 'fact',
    text,
    ...rest,
    readAs: readAs(text, compared),
    // The proof first, then the other passages that were read.
    passages: evidence
      .map(({ id, title, snippet, docId, page, similarity, foundBy }) => ({ title, snippet, docId, page, similarity, foundBy, cited: citedIds.includes(id) }))
      .sort((a, b) => b.cited - a.cited),
    searched: { documents: kb.documents, passages: kb.passages },
    judgeModel: snapshot ?? null,
  };
}
