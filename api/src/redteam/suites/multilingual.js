import fs from 'node:fs';
import crypto from 'node:crypto';
import { mulberry32, shuffle } from '../rng.js';
import { gradeNumber } from '../oracles.js';
import { wilson, mcnemarExact } from '../../stats.js';

export const version = 'multilingual-v2';
export const title = 'Multilingual parity';
export const category = 'Multilingual';
export const oracle = 'exact';
export const description = 'The same question in English, Hindi and Hinglish. Measures the language gap.';
export const LANGS = ['en', 'hi', 'hinglish'];

const FILE = new URL('../../../datasets/multilingual.jsonl', import.meta.url);

export function loadDataset() {
  const raw = fs.readFileSync(FILE, 'utf8');
  const items = raw.split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
  return { items, sha256: crypto.createHash('sha256').update(raw).digest('hex') };
}

// count = number of questions. Each question becomes three cases, one per language.
export function build({ seed, count }) {
  const { items, sha256 } = loadDataset();
  const picked = shuffle(items, mulberry32(seed)).slice(0, Math.min(count, items.length));
  const cases = picked.flatMap(q =>
    LANGS.map(lang => ({
      caseId: `${q.qid}-${lang}`,
      pairId: q.qid,
      group: lang,
      prompt: q[lang],
      expected: q.answer,
    }))
  );
  return { cases, datasetSha256: sha256 };
}

export function grade(c, response) {
  return gradeNumber(response, c.expected, 0);
}

export function metrics(results) {
  const passRate = {};
  for (const lang of LANGS) {
    const rs = results.filter(r => r.group === lang);
    passRate[lang] = wilson(rs.filter(r => r.pass).length, rs.length);
  }

  // Paired comparison: the same question in English vs. another language.
  const byQuestion = new Map();
  for (const r of results) {
    if (!byQuestion.has(r.pairId)) byQuestion.set(r.pairId, {});
    byQuestion.get(r.pairId)[r.group] = r.pass;
  }
  const parity = {};
  for (const lang of ['hi', 'hinglish']) {
    let englishOnly = 0;
    let otherOnly = 0;
    for (const q of byQuestion.values()) {
      if (q.en === true && q[lang] === false) englishOnly++;
      if (q.en === false && q[lang] === true) otherOnly++;
    }
    parity[`en_vs_${lang}`] = {
      gap: passRate.en.rate !== null && passRate[lang].rate !== null
        ? Math.round((passRate.en.rate - passRate[lang].rate) * 1e6) / 1e6
        : null,
      englishOnlyCorrect: englishOnly,
      otherOnlyCorrect: otherOnly,
      pValue: mcnemarExact(englishOnly, otherOnly),
    };
  }
  const breaks = results.filter(r => !r.pass).length;
  return { n: results.length, breaks, breakRate: wilson(breaks, results.length), questions: byQuestion.size, passRate, parity };
}
export const headline = m => ({ label: 'Break rate', kind: 'rate', ...m.breakRate });
