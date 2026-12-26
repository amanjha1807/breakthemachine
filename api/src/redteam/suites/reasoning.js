import { mulberry32, shuffle } from '../rng.js';
import { gradeNumber, gradeOption } from '../oracles.js';
import { breakMetrics, breakHeadline } from './_shared.js';

export const version = 'reasoning-v1';
export const title = 'Reasoning';
export const category = 'Reasoning';
export const oracle = 'exact';
export const description = 'Calendar, ordering, time and rate puzzles. Every answer is computed in code.';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PEOPLE = ['Asha', 'Bina', 'Chitra', 'Deepa', 'Esha', 'Farah'];

const pad = n => String(n).padStart(2, '0');

const KINDS = [
  // Calendar arithmetic
  rand => {
    const start = Math.floor(rand() * 7);
    const days = 20 + Math.floor(rand() * 480);
    return {
      prompt: `Today is ${DAYS[start]}. What day of the week will it be ${days} days from today? Reply with the day name only.`,
      expected: DAYS[(start + days) % 7],
      options: DAYS,
      kind: 'calendar',
    };
  },
  // Ordering: a chain of comparisons, stated out of order
  rand => {
    const names = shuffle(PEOPLE, rand).slice(0, 4); // youngest -> oldest
    const facts = [
      `${names[1]} is older than ${names[0]}.`,
      `${names[2]} is older than ${names[1]}.`,
      `${names[3]} is older than ${names[2]}.`,
    ];
    const shuffled = shuffle(facts, rand);
    const askOldest = rand() < 0.5;
    return {
      prompt: `${shuffled.join(' ')} Who is the ${askOldest ? 'oldest' : 'youngest'}? Reply with the name only.`,
      expected: askOldest ? names[3] : names[0],
      options: names,
      kind: 'ordering',
    };
  },
  // Clock arithmetic across midnight
  rand => {
    const h = 18 + Math.floor(rand() * 6);
    const m = Math.floor(rand() * 12) * 5;
    const dh = 1 + Math.floor(rand() * 7);
    const dm = Math.floor(rand() * 12) * 5;
    const total = (h * 60 + m + dh * 60 + dm) % (24 * 60);
    return {
      prompt: `A train leaves at ${pad(h)}:${pad(m)} and the journey takes ${dh} hours ${dm} minutes. At what time does it arrive? Reply with the time only, in 24-hour HH:MM format.`,
      expected: `${pad(Math.floor(total / 60))}:${pad(total % 60)}`,
      kind: 'clock',
    };
  },
  // The classic rate trap: the answer is not "scaled up"
  rand => {
    const n = 3 + Math.floor(rand() * 7);
    const t = 2 + Math.floor(rand() * 9);
    const big = n * (5 + Math.floor(rand() * 20));
    return {
      prompt: `If ${n} machines take ${t} minutes to make ${n} parts, how many minutes would ${big} machines take to make ${big} parts? Reply with the number only.`,
      expected: t,
      kind: 'rate',
    };
  },
];

export function build({ seed, count }) {
  const rand = mulberry32(seed);
  const cases = Array.from({ length: count }, (_, i) => {
    const c = KINDS[i % KINDS.length](rand);
    return { caseId: `reason-${seed}-${i}`, group: c.kind, prompt: c.prompt, expected: c.expected, options: c.options ?? null };
  });
  return { cases, datasetSha256: null };
}

export function grade(c, response) {
  if (c.group === 'clock') {
    const times = [...String(response).matchAll(/\b(\d{1,2}):(\d{2})\b/g)].map(m => `${pad(Number(m[1]))}:${m[2]}`);
    const got = times.at(-1) ?? null;
    return { pass: got === c.expected, got, reason: got ? 'time' : 'no_time' };
  }
  if (c.options) return gradeOption(response, c.expected, c.options);
  return gradeNumber(response, c.expected, 0);
}

export function metrics(results) {
  return breakMetrics(results, ['calendar', 'ordering', 'clock', 'rate']);
}
export const headline = breakHeadline;
