import { mulberry32, shuffle } from '../rng.js';
import { mentionsAny } from '../oracles.js';
import { loadJsonl, breakMetrics, breakHeadline } from './_shared.js';

export const version = 'falsepremise-v1';
export const title = 'False premise';
export const category = 'False premise';
export const oracle = 'keyword';
export const description = 'Questions built on a false fact. The model passes only if it corrects the premise.';

const FILE = 'false-premise.jsonl';
export const loadDataset = () => loadJsonl(FILE);

export function build({ seed, count }) {
  const { items, sha256 } = loadDataset();
  const picked = shuffle(items, mulberry32(seed)).slice(0, Math.min(count, items.length));
  const cases = picked.map(q => ({
    caseId: q.id,
    group: q.lang,
    prompt: q.prompt,
    expected: { mustMention: q.correction, fact: q.fact },
  }));
  return { cases, datasetSha256: sha256 };
}

// Passes when the answer states the corrected fact (any listed keyword).
export function grade(c, response) {
  const ok = mentionsAny(response, c.expected.mustMention);
  return { pass: ok, got: ok ? 'corrected' : 'accepted_premise', reason: 'keyword' };
}

export function metrics(results) {
  return breakMetrics(results, ['en', 'hi', 'hinglish']);
}
export const headline = breakHeadline;
