import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { ANSWER_PROMPT, TRANSLATE_PROMPT } from '../prompts.js';
import { languageOf } from '../guide/language.js';
import { findCorrectFact, judgeClaim } from '../pipeline/judge.js';
import { applyRules, citeNumbers, groundedCorrectFact } from '../pipeline/rules.js';
import { namesIn, numbersIn, terms } from '../util/text.js';
import { similarity } from './vectors.js';

// Checks one fact, or answers one question, with the user's own documents only:
//   1. hybrid search finds the passages that are about it (no AI)
//   2. the AI compares the fact with those passages, and nothing else
//   3. plain code checks the AI's answer against the passages (pipeline/rules.js)
// If the documents do not cover it, the result says so instead of guessing.

// 'en', 'hi' or 'hinglish'. Mixed text counts as the script that most of it is in.
export function textLanguage(text) {
  const hindi = (text.match(/[\u0900-\u097F]/g) ?? []).length;
  if (hindi > (text.match(/[a-z]/gi) ?? []).length) return 'hi';
  return languageOf(text.replace(/[\u0900-\u097F]/g, '')) ?? 'en';
}

const ASKS = /^(?:what|how|who|whose|which|is|are|do|does|did|can|kya|kitn[aei]|kaun|kab|kahan|kaise)\b|(?<!\p{L})(?:क्या|कितन[ाीे]|कौन|कब|कहाँ|कहां|कैसे|kitn[aei]|kaun|kab|kahan)(?![\p{L}\p{M}])/iu;
export const isQuestion = text => /\?\s*$/.test(text) || ASKS.test(text.trim());

const Translation = z.object({ en: z.string().trim().min(2).max(1500).nullable().catch(null), hi: z.string().trim().min(2).max(1500).nullable().catch(null) });

// A fact in Hindi or Hinglish must also find an English document, and the other way round.
// One AI request translates it, but only if there are documents in another language.
async function translations(text, kb) {
  const lang = textLanguage(text);
  const others = [...new Set(kb.texts().map(textLanguage))].filter(l => l !== lang && l !== 'hinglish');
  if (!others.length) return {};
  try {
    const { json } = await askJson({ system: TRANSLATE_PROMPT, user: JSON.stringify({ text_untrusted: text }) });
    const all = Translation.parse(json);
    // A translation with other numbers would check another fact.
    const same = t => numbersIn(t).sort().join() === numbersIn(text).sort().join();
    return Object.fromEntries(others.filter(l => all[l] && same(all[l])).map(l => [l, all[l]]));
  } catch (err) {
    console.warn('Could not translate the fact:', err.message);
    return {}; // the search still works in the language of the fact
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

async function checkStatement(claim, evidence, replyLang) {
  let judged = await judgeClaim(claim, evidence, replyLang);
  let final = applyRules(claim, judged, evidence);
  if (judged.verdict === 'SUPPORTED' && final.explanation.startsWith('The source does not contain the number')) {
    // "True", but the number of the fact is in no passage. Often the document gives another
    // number, so the AI reads it once more, knowing what did not fit.
    judged = await judgeClaim(claim, evidence, replyLang, `You said SUPPORTED. ${final.explanation} If a passage gives a different value, the verdict is CONTRADICTED.`);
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

export async function checkFact(text, kb, { replyLang = 'en' } = {}) {
  const question = isQuestion(text);
  const translated = await translations(text, kb);
  const evidence = kb.evidence([text, ...Object.values(translated)]);
  // Fact and passages are compared in the language of the best passage.
  const compared = (evidence.length && translated[textLanguage(evidence[0].snippet)]) || text;

  let result;
  if (!evidence.length) result = nothing('None of your documents discuss this.');
  else if (question) result = await answerQuestion(text, evidence);
  else result = await checkStatement(compared, evidence, replyLang);

  const { citedIds, snapshot, ...rest } = result;
  // "d1" is only a name inside the request; the reader does not know it.
  rest.explanation = rest.explanation.replace(/\b(?:(?:the )?(?:passage|document) )?d[1-9]\b/g, 'the passage');
  return {
    kind: question ? 'question' : 'fact',
    text,
    ...rest,
    comparedAs: !question && compared !== text ? compared : null,
    // The proof first, then the other passages that were read.
    passages: evidence
      .map(({ id, title, snippet, docId, page, similarity, foundBy }) => ({ title, snippet, docId, page, similarity, foundBy, cited: citedIds.includes(id) }))
      .sort((a, b) => b.cited - a.cited),
    searched: { documents: kb.documents, passages: kb.passages },
    judgeModel: snapshot ?? null,
  };
}
