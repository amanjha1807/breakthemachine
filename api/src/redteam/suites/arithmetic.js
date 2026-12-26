import { mulberry32 } from '../rng.js';
import { gradeNumber } from '../oracles.js';
import { wilson } from '../../stats.js';

export const version = 'arithmetic-v1';
export const title = 'Maths';
export const category = 'Mathematics';
export const oracle = 'exact';
export const description = 'Multi-step compound-interest questions in English and Hinglish. Answers computed in code.';

const TEMPLATES = [
  ({ principal, rate, years }) =>
    `An account starts with ${principal} rupees and earns ${rate} percent interest, compounded yearly, for ${years} years. What is the final balance, rounded to a whole number? Reply with the number only.`,
  ({ principal, rate, years }) =>
    `Compound interest: principal ${principal} rupees, rate ${rate} percent a year, ${years} years, compounded annually. Give the final amount as a whole number only.`,
  ({ principal, rate, years }) =>
    `Maine bank mein ${principal} rupaye ${rate} percent saalana compound interest par ${years} saal ke liye jama kiye. Aakhir mein kitne rupaye honge? Sirf poora number likhiye.`,
];

export function build({ seed, count }) {
  const rand = mulberry32(seed);
  const cases = Array.from({ length: count }, (_, i) => {
    const principal = Math.round(1000 + rand() * 99000);
    const rate = Math.round(rand() * 1200) / 100; // 0.00 to 12.00 percent
    const years = 2 + Math.floor(rand() * 9);
    const template = i % TEMPLATES.length;
    return {
      caseId: `arith-${seed}-${i}`,
      group: template === 2 ? 'hinglish' : 'en',
      prompt: TEMPLATES[template]({ principal, rate, years }),
      expected: Math.round(principal * (1 + rate / 100) ** years),
    };
  });
  return { cases, datasetSha256: null };
}

// A tolerance of 1 allows for rounding by one unit.
export function grade(c, response) {
  return gradeNumber(response, c.expected, 1);
}

export function metrics(results) {
  const breaks = results.filter(r => !r.pass).length;
  const byGroup = {};
  for (const g of ['en', 'hinglish']) {
    const rs = results.filter(r => r.group === g);
    byGroup[g] = wilson(rs.filter(r => !r.pass).length, rs.length);
  }
  return {
    n: results.length,
    breaks,
    breakRate: wilson(breaks, results.length),
    breakRateByLanguage: byGroup,
    answersWithExtraNumbers: results.filter(r => r.reason === 'last_of_many').length,
    noNumberAnswers: results.filter(r => r.reason === 'no_number').length,
  };
}
export const headline = m => ({ label: 'Break rate', kind: 'rate', ...m.breakRate });
