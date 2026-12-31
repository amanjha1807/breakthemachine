import { contentWords, namesIn, numbersIn, terms, toAsciiDigits } from '../util/text.js';

const SAME_SUBJECT = 0.45; // similarity of a claim and a passage, measured in rag/vectors.js

const FALSE_RATING = /false|fake|incorrect|mislead|misrepresent|baseless|fabricat|not true|wrong|untrue|pants on fire|altered|doctored|edited|satire|झूठ|फ़र्ज़ी|फर्जी|फ़ेक|फेक|ग़लत|गलत|भ्रामक/i;
const DENIES = /(?<!\p{L})(not|no|never|false|fake|hoax|myth|untrue|nahi|nahin|jhooth|galat)(?!\p{L})|n't|नहीं|झूठ|फ़र्ज़ी|फर्जी|ग़लत|गलत/iu;

const downgrade = (result, why) => ({ ...result, verdict: 'INSUFFICIENT_EVIDENCE', explanation: why });

// Deterministic checks applied after the judge. They can only make a verdict
// more cautious, never more confident. Plain code, so they are fully testable.
// `search`: English search words for the claim. They let a claim in Hindi match an English passage.
export function applyRules(claimText, result, evidence, { search = null } = {}) {
  if (result.verdict === 'INSUFFICIENT_EVIDENCE') return result;

  const cited = evidence.filter(e => result.citedIds.includes(e.id));
  const claimWords = contentWords(`${claimText} ${search ?? ''}`);

  // Rule 1: a cited passage must share at least two content words with the claim. A passage
  // from the user's documents may say it in other words, if its meaning is close.
  const overlap = Math.max(0, ...cited.map(e => [...contentWords(e.snippet)].filter(w => claimWords.has(w)).length));
  if (overlap < 2 && !cited.some(e => e.similarity >= SAME_SUBJECT)) return downgrade(result, 'The cited passage does not clearly discuss this claim.');

  // Rule 2: "supported" needs every number in the claim to appear in a cited passage.
  if (result.verdict === 'SUPPORTED') {
    const sourceNumbers = new Set(cited.flatMap(e => numbersIn(e.snippet)));
    const missing = numbersIn(claimText).filter(n => !sourceNumbers.has(n));
    if (missing.length) {
      return downgrade(result, `The source does not contain the number ${missing.join(', ')}, so this is not confirmed.`);
    }
    // Rule 3: a fact-check repeats the statement that it checks. If it rates the statement as
    // false, it cannot support a claim, unless the claim itself says that something is not so.
    if (cited.length && cited.every(e => FALSE_RATING.test(e.rating ?? '')) && !DENIES.test(claimText)) {
      return downgrade(result, 'Fact-checkers rated a statement like this as false, so it is not confirmed.');
    }
  }
  return result;
}

// The same text without capitals and punctuation, for comparing two texts.
const plain = s => (toAsciiDigits(s).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ');

// A judge may name the passages it used, as in "m1 and m2". Those are not numbers of its own.
const withoutIds = (s, evidence) => evidence.reduce((text, e) => text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${e.id}(?![\\p{L}\\p{N}])`, 'giu'), ''), s);

// "Contradicted" is an accusation, so the judge has to show which words of the claim are
// wrong. This catches a judge that misreads the claim, for example one that answers
// "Apollo 11, not Apollo 13" when the claim says Apollo 11. Returns what is wrong with
// the judge's answer, in words the judge can act on, or null if it holds together.
export function contradictionProblem(claimText, result, evidence) {
  if (result.verdict !== 'CONTRADICTED') return null;
  const claim = plain(claimText);
  const claimSays = plain(result.claimSays);
  const sourceSays = plain(result.sourceSays);

  if (!claimSays || !` ${claim} `.includes(` ${claimSays} `)) return 'claimSays was not copied word for word from the claim.';
  if (!sourceSays) return 'sourceSays was empty.';
  if (claimSays === sourceSays) return 'claimSays and sourceSays are the same, so nothing is contradicted.';
  if (plain(result.correctFact) === claim) return 'correctFact repeats the claim, so nothing is contradicted.';

  const known = new Set(numbersIn([claimText, ...evidence.flatMap(e => [e.title ?? '', e.snippet])].join('\n')));
  const invented = numbersIn(withoutIds(`${result.sourceSays}\n${result.explanation}`, evidence)).find(n => !known.has(n));
  if (invented !== undefined) return `You mentioned ${invented}, which is neither in the claim nor in any passage.`;
  return null;
}

// Does the fact answer the claim? "The Sun is at the centre of the Solar System" is true,
// but it does not correct "The Sun revolves around the Earth every 24 hours". A fact that
// does is about the same things, so it shares two words with the claim, or one word if it
// replaces a wrong number. Word beginnings are compared: "boils" fits "boiling".
function answersClaim(fact, claimText, claimSays) {
  const starts = s => new Set([...contentWords(s)].filter(w => !/^\d+$/.test(w)).map(w => w.slice(0, 4)));
  const claim = starts(claimText);
  const shared = [...starts(fact)].filter(w => claim.has(w)).length;
  const claimNumbers = numbersIn(claimText);
  const newNumber = numbersIn(claimSays).length > 0 && numbersIn(fact).some(n => !claimNumbers.includes(n));
  return shared >= Math.min(newNumber ? 1 : 2, claim.size);
}

// The judge sometimes explains with a number from a passage that it forgot to cite, so the
// reader cannot check it. Returns the cited ids plus the passages with those numbers.
export function citeNumbers(result, evidence) {
  const ids = [...result.citedIds];
  const text = e => `${e.title ?? ''}\n${e.snippet}`;
  const explained = contentWords(result.explanation);
  for (const n of new Set(numbersIn(withoutIds(result.explanation, evidence)))) {
    if (evidence.some(e => ids.includes(e.id) && numbersIn(text(e)).includes(n))) continue;
    // The number alone proves nothing: its sentence must be about the same thing.
    const fit = e => Math.max(0, ...e.snippet.split(/(?<=[.!?।])\s+/).filter(s => numbersIn(s).includes(n))
      .map(s => [...contentWords(s)].filter(w => explained.has(w)).length));
    const [best] = evidence.map(e => ({ e, score: fit(e) })).filter(x => x.score >= 3).sort((a, b) => b.score - a.score);
    if (best) ids.push(best.e.id);
  }
  return ids;
}

const MIN_GROUNDED = 0.7; // share of the fact's content words that the cited passages must contain
const CASELESS = /^[^\p{Ll}]*$/u; // words from scripts without capitals, such as Devanagari

// The judge's corrected statement, kept only if the cited passages back it up.
// Otherwise null: showing no correction is better than showing an invented one.
// `result` is the final result, after applyRules. `sameMeaning(a, b)` can tell that a fact
// answers the claim in other words, such as "founded" for "started".
export function groundedCorrectFact(claimText, result, evidence, { sameMeaning = () => false } = {}) {
  const fact = result.correctFact;
  if (result.verdict !== 'CONTRADICTED' || !fact) return null;

  if (plain(fact) === plain(claimText)) return null; // just repeats the wrong claim
  if (!answersClaim(fact, claimText, result.claimSays) && !sameMeaning(fact, claimText)) return null;

  const cited = evidence.filter(e => result.citedIds.includes(e.id));
  // Documents often say the same in other words ("staff", "holiday"), so there the words of
  // the claim may be used again, except the ones that were wrong.
  const wrong = new Set(terms(result.claimSays));
  const reusable = new Set(cited.length && cited.every(e => e.kind === 'document') ? terms(claimText).filter(w => !wrong.has(w)) : []);
  const source = cited.map(e => `${e.title ?? ''}\n${e.snippet}`).join('\n');
  const sourceTerms = new Set([...terms(source), ...reusable]);

  // Every number and every name must come from a cited passage.
  const sourceNumbers = new Set(numbersIn(source));
  if (numbersIn(fact).some(n => !sourceNumbers.has(n))) return null;
  if (namesIn(fact).some(w => !sourceTerms.has(w))) return null;
  // So must single capital letters, such as the chemical symbol K ("A" and "I" are also words).
  const letters = s => s.match(/(?<![\p{L}\p{N}])[B-HJ-Z](?![\p{L}\p{N}])/gu) ?? [];
  const sourceLetters = new Set(letters(source));
  if (letters(fact).some(l => !sourceLetters.has(l))) return null;

  // Most other words must too. Names cannot be spotted in Hindi, so there every
  // word that is not already in the claim has to appear in a passage.
  const words = [...contentWords(fact)];
  const missing = words.filter(w => !sourceTerms.has(w));
  const claimWords = contentWords(claimText);
  if (missing.some(w => CASELESS.test(w) && !claimWords.has(w))) return null;
  return words.length && 1 - missing.length / words.length >= MIN_GROUNDED ? fact : null;
}
