import fs from 'node:fs';
import crypto from 'node:crypto';
import { staticScan, AUDITOR_VERSION } from './audit.js';
import { wilson } from '../stats.js';

const FILE = new URL('../../datasets/code-audit.jsonl', import.meta.url);
const BLOCKING = new Set(['critical', 'high', 'medium']);

// Measures the static auditor on labelled snippets. Deterministic and offline,
// so anyone gets the same numbers by running it.
//   catch rate      = vulnerable snippets where the expected weakness (CWE) is found
//   false positives = clean snippets with any medium-or-worse finding
export async function runCodeBenchmark() {
  const raw = fs.readFileSync(FILE, 'utf8');
  const items = raw.split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
  const records = [];
  let pos = 0, caught = 0, neg = 0, falseAlarms = 0, flaggedTotal = 0, flaggedCorrect = 0;
  for (const it of items) {
    const { findings } = await staticScan(it.code, it.language);
    const serious = findings.filter(f => BLOCKING.has(f.severity));
    if (it.vulnerable) {
      pos++;
      const hit = findings.some(f => f.cwe === it.expectCwe);
      if (hit) caught++;
      if (serious.length) {
        flaggedTotal++;
        flaggedCorrect++;
      }
      records.push({ id: it.id, language: it.language, vulnerable: true, expectCwe: it.expectCwe, caught: hit, found: findings.map(f => f.cwe ?? f.ruleId) });
    } else {
      neg++;
      if (serious.length) {
        falseAlarms++;
        flaggedTotal++;
      }
      records.push({ id: it.id, language: it.language, vulnerable: false, falseAlarm: serious.length > 0, found: serious.map(f => f.cwe ?? f.ruleId) });
    }
  }
  return {
    set: 'code-audit',
    auditorVersion: AUDITOR_VERSION,
    datasetSha256: crypto.createHash('sha256').update(raw).digest('hex'),
    items: items.length,
    vulnerable: pos,
    clean: neg,
    catchRate: wilson(caught, pos),
    falsePositiveRate: wilson(falseAlarms, neg),
    precision: wilson(flaggedCorrect, flaggedTotal),
    records,
  };
}
