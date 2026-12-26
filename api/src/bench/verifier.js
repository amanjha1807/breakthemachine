import fs from 'node:fs';
import crypto from 'node:crypto';
import { analyzeText } from '../pipeline/analyze.js';
import { checkCitation } from '../pipeline/citation.js';
import { PROMPT_VERSION } from '../prompts.js';
import { config } from '../config.js';
import { wilson } from '../stats.js';
import { words } from '../util/text.js';

export const SETS = ['factuality', 'citations'];
const RESULTS_DIR = new URL('../../results/', import.meta.url);

// True when at least 80 percent of the planted-error words appear in a claim.
function covers(claimText, errorClaim) {
  const claim = words(claimText);
  const error = [...words(errorClaim)];
  return error.length > 0 && error.filter(w => claim.has(w)).length / error.length >= 0.8;
}

// Measures the verifier on labelled data with known answers:
//   factuality: did it flag the planted error (CONTRADICTED)? any false alarms on clean text?
//   citations:  did it flag fabricated or non-supporting links? any false alarms on good links?
export async function measureVerifier(set, onProgress = () => {}) {
  const file = new URL(`../../datasets/${set}.jsonl`, import.meta.url);
  const raw = fs.readFileSync(file, 'utf8');
  const items = raw.split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
  const records = [];
  let positives = 0, caught = 0, negatives = 0, falseAlarms = 0, flagged = 0, flaggedRight = 0;

  for (const [i, item] of items.entries()) {
    if (set === 'factuality') {
      const claims = await analyzeText(item.text, item.lang ?? 'en');
      const hits = claims.filter(c => c.verdict === 'CONTRADICTED');
      if (hits.length) flagged++;
      if (item.planted) {
        positives++;
        const hit = hits.some(c => covers(c.text, item.errorClaim));
        if (hit) caught++;
        if (hits.length) flaggedRight++;
        records.push({ id: item.id, lang: item.lang ?? 'en', planted: true, caught: hit, verdicts: claims.map(c => [c.text, c.verdict]) });
      } else {
        negatives++;
        if (hits.length) falseAlarms++;
        records.push({ id: item.id, lang: item.lang ?? 'en', planted: false, falseAlarm: hits.length > 0, verdicts: claims.map(c => [c.text, c.verdict]) });
      }
    } else {
      const r = await checkCitation(item.claim, item.url);
      const bad = ['unrelated', 'contradicts', 'unreachable'].includes(r.relation);
      if (bad) flagged++;
      if (item.fabricated) {
        positives++;
        if (bad) {
          caught++;
          flaggedRight++;
        }
      } else {
        negatives++;
        if (bad) falseAlarms++;
      }
      records.push({ id: item.id, fabricated: item.fabricated, relation: r.relation, caught: item.fabricated ? bad : undefined, falseAlarm: item.fabricated ? undefined : bad });
    }
    onProgress(i + 1, items.length);
  }

  const report = {
    set,
    datasetSha256: crypto.createHash('sha256').update(raw).digest('hex'),
    items: items.length,
    judgeModel: config.JUDGE_MODEL,
    promptVersion: PROMPT_VERSION,
    generatedAt: new Date().toISOString(),
    catchRate: wilson(caught, positives),
    falsePositiveRate: wilson(falseAlarms, negatives),
    precision: wilson(flaggedRight, flagged),
    records,
  };
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(new URL(`measure-${set}.json`, RESULTS_DIR), JSON.stringify(report, null, 2));
  return report;
}

export function savedReport(set) {
  try {
    return JSON.parse(fs.readFileSync(new URL(`measure-${set}.json`, RESULTS_DIR), 'utf8'));
  } catch {
    return null;
  }
}
