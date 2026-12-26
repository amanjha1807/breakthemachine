import { contentWords, numbersIn } from '../util/text.js';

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
