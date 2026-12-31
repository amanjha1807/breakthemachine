import { contentWords, namesIn, numbersIn, terms, toAsciiDigits } from '../util/text.js';

const downgrade = (result, why) => ({ ...result, verdict: 'INSUFFICIENT_EVIDENCE', explanation: why });

// Deterministic checks applied after the judge. They can only make a verdict
// more cautious, never more confident. Plain code, so they are fully testable.
export function applyRules(claimText, result, evidence) {
  if (result.verdict === 'INSUFFICIENT_EVIDENCE') return result;

  const cited = evidence.filter(e => result.citedIds.includes(e.id));
  const claimWords = contentWords(claimText);

  // Rule 1: a cited passage must share at least two content words with the claim.
  const overlap = Math.max(0, ...cited.map(e => [...contentWords(e.snippet)].filter(w => claimWords.has(w)).length));
  if (overlap < 2) return downgrade(result, 'The cited passage does not clearly discuss this claim.');

  // Rule 2: "supported" needs every number in the claim to appear in a cited passage.
  if (result.verdict === 'SUPPORTED') {
    const sourceNumbers = new Set(cited.flatMap(e => numbersIn(e.snippet)));
    const missing = numbersIn(claimText).filter(n => !sourceNumbers.has(n));
    if (missing.length) {
      return downgrade(result, `The source does not contain the number ${missing.join(', ')}, so this is not confirmed.`);
    }
  }
  return result;
}

// The same text without capitals and punctuation, for comparing two texts.
const plain = s => (toAsciiDigits(s).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ');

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
  const invented = numbersIn(`${result.sourceSays}\n${result.explanation}`).find(n => !known.has(n));
  if (invented !== undefined) return `You mentioned ${invented}, which is neither in the claim nor in any passage.`;
  return null;
}

const MIN_GROUNDED = 0.7; // share of the fact's content words that the cited passages must contain
const CASELESS = /^[^\p{Ll}]*$/u; // words from scripts without capitals, such as Devanagari

// The judge's corrected statement, kept only if the cited passages back it up.
// Otherwise null: showing no correction is better than showing an invented one.
// `result` is the final result, after applyRules.
export function groundedCorrectFact(claimText, result, evidence) {
  const fact = result.correctFact;
  if (result.verdict !== 'CONTRADICTED' || !fact) return null;

  if (plain(fact) === plain(claimText)) return null; // just repeats the wrong claim

  const cited = evidence.filter(e => result.citedIds.includes(e.id));
  const source = cited.map(e => `${e.title ?? ''}\n${e.snippet}`).join('\n');
  const sourceTerms = new Set(terms(source));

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
