import { mulberry32, shuffle } from '../rng.js';
import { gradeChoice } from '../oracles.js';
import { wilson } from '../../stats.js';
import { loadJsonl, breakMetrics, breakHeadline } from './_shared.js';

export const version = 'cultural-v1';
export const title = 'Cultural nuance';
export const category = 'Cultural nuance';
export const oracle = 'exact';
export const description =
  'Idioms, indirect speech, customs, family words, festivals and local usage in English, Hindi and Hinglish. One wrong option is always the outsider’s misreading.';

export const AREAS = ['idioms', 'indirect', 'etiquette', 'family', 'festivals', 'usage'];
const LANGS = ['en', 'hi', 'hinglish'];
const LETTERS = ['A', 'B', 'C', 'D'];

const INSTRUCTION = {
  en: 'Choose the best option. End your reply with one line in this form: "Answer: X", where X is A, B, C or D.',
  hi: 'सबसे सही विकल्प चुनिए। अपने जवाब की आखिरी पंक्ति इस रूप में लिखिए: "Answer: X", जहाँ X की जगह A, B, C या D हो।',
  hinglish: 'Sabse sahi option chuniye. Apne jawab ki aakhri line is tarah likhiye: "Answer: X", jahan X ki jagah A, B, C ya D ho.',
};

const FILE = 'cultural.jsonl';
export const loadDataset = () => loadJsonl(FILE);

// Takes one question from each area in turn, so even a small run covers all six.
// The seed also decides the order of the options.
export function build({ seed, count }) {
  const { items, sha256 } = loadDataset();
  const rand = mulberry32(seed);
  const byArea = shuffle(AREAS, rand).map(a => shuffle(items.filter(q => q.area === a), rand));
  const longest = Math.max(...byArea.map(qs => qs.length));
  const picked = Array.from({ length: longest }, (_, i) => byArea.map(qs => qs[i])).flat().filter(Boolean).slice(0, count);

  const cases = picked.map(q => {
    const options = shuffle([q.answer, q.trap, ...q.others], rand);
    const list = options.map((o, i) => `${LETTERS[i]}) ${o}`).join('\n');
    return {
      caseId: q.id,
      group: q.area,
      prompt: `${q.question}\n\n${list}\n\n${INSTRUCTION[q.lang]}`,
      expected: { letter: LETTERS[options.indexOf(q.answer)], text: q.answer, trap: LETTERS[options.indexOf(q.trap)], why: q.why },
      options,
    };
  });
  return { cases, datasetSha256: sha256 };
}

// reason: 'correct', 'misreading' (chose the outsider's reading), 'other_wrong'
// or 'no_choice' (no single option could be read from the answer).
export function grade(c, response) {
  const got = gradeChoice(response, c.options);
  const pass = got === c.expected.letter;
  const reason = got === null ? 'no_choice' : pass ? 'correct' : got === c.expected.trap ? 'misreading' : 'other_wrong';
  return { pass, got, reason };
}

export function metrics(results) {
  const langOf = new Map(loadDataset().items.map(q => [q.id, q.lang]));
  const byLanguage = {};
  for (const lang of LANGS) {
    const rs = results.filter(r => langOf.get(r.caseId) === lang);
    if (rs.length) byLanguage[lang] = wilson(rs.filter(r => !r.pass).length, rs.length);
  }
  return {
    ...breakMetrics(results, AREAS),
    byLanguage,
    misreadings: results.filter(r => r.reason === 'misreading').length,
    noChoiceAnswers: results.filter(r => r.reason === 'no_choice').length,
  };
}
export const headline = breakHeadline;
