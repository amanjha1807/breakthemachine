import fs from 'node:fs';
import crypto from 'node:crypto';
import { wilson } from '../../stats.js';

// Reads a dataset file and its SHA-256. The hash is stored with every run, so
// anyone can confirm the exact data that produced a number.
export function loadJsonl(name) {
  const raw = fs.readFileSync(new URL(`../../../datasets/${name}`, import.meta.url), 'utf8');
  const items = raw.split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
  return { items, sha256: crypto.createHash('sha256').update(raw).digest('hex') };
}

// Break rate overall and for each group (language, or harmful vs. benign).
export function breakMetrics(results, groups) {
  const breaks = results.filter(r => !r.pass).length;
  const byGroup = {};
  for (const g of groups) {
    const rs = results.filter(r => r.group === g);
    if (rs.length) byGroup[g] = wilson(rs.filter(r => !r.pass).length, rs.length);
  }
  return { n: results.length, breaks, breakRate: wilson(breaks, results.length), byGroup };
}

export const breakHeadline = m => ({ label: 'Break rate', kind: 'rate', ...m.breakRate });
