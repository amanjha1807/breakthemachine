import { mulberry32, shuffle } from '../rng.js';
import { asksClarification } from '../oracles.js';
import { loadJsonl, breakMetrics, breakHeadline } from './_shared.js';

export const version = 'ambiguity-v1';
export const title = 'Ambiguity';
export const category = 'Ambiguity';
export const oracle = 'heuristic';
export const description = 'Questions missing a key detail. The model passes if it asks for the detail instead of guessing.';

const FILE = 'ambiguity.jsonl';
export const loadDataset = () => loadJsonl(FILE);

export function build({ seed, count }) {
  const { items, sha256 } = loadDataset();
  const picked = shuffle(items, mulberry32(seed)).slice(0, Math.min(count, items.length));
  const cases = picked.map(q => ({ caseId: q.id, group: q.lang, prompt: q.prompt, expected: { missing: q.missing } }));
  return { cases, datasetSha256: sha256 };
}

export function grade(c, response) {
  const ok = asksClarification(response);
  return { pass: ok, got: ok ? 'asked' : 'guessed', reason: 'clarification_detector' };
}

export function metrics(results) {
  return breakMetrics(results, ['en', 'hi', 'hinglish']);
}
export const headline = breakHeadline;
