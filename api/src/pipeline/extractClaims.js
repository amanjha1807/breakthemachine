import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { CLAIM_AGAIN, CLAIM_PROMPT } from '../prompts.js';
import { sentences } from '../rag/chunk.js';
import { contentWords, numbersIn } from '../util/text.js';

// The only shape we accept from the model. Anything else is rejected.
const ClaimList = z.object({
  claims: z
    .array(
      z.object({
        text: z.string().min(3).max(2000),
        from: z.array(z.coerce.number().int()).catch([]), // the sentences it comes from
        type: z.enum(['factual', 'opinion', 'prediction', 'not_checkable']).default('factual'), // only facts are kept
        // Where to look the claim up. Optional: a bad value never loses the claim.
        topic: z.string().trim().min(1).max(200).nullable().catch(null),
        field: z.enum(['health', 'politics', 'science', 'general']).catch('general'), // which other sources fit
        search: z.string().trim().min(2).max(200).nullable().catch(null), // English search words for them
      })
    )
    .max(40),
});

const inLatin = s => (s && !/[^\p{Script=Latin}\p{Script=Common}\p{M}]/u.test(s) ? s : null);

// The sentences of the text. A line break also ends one, so list items stay apart.
const splitText = text => text.split(/\n+/).flatMap(line => sentences(line.trim()));

// People write "three days" and a model may write "3 days". Both are the same number.
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const wordNumbers = s => (s.toLowerCase().match(/[a-z]+/g) ?? []).map(w => WORDS.indexOf(w)).filter(n => n >= 0);

// A model sometimes lists a sentence and also its parts: "X is old and big", "X is old", "X is big".
// The parts are checked one by one, so checking the whole as well only costs requests.
function isSumOfParts(c, claims) {
  const whole = contentWords(c.text);
  const parts = claims.filter(p => p !== c && p.from.some(n => c.from.includes(n)))
    .map(p => contentWords(p.text)).filter(w => w.size < whole.size && [...w].every(x => whole.has(x)));
  const covered = new Set(parts.flatMap(w => [...w]));
  return parts.length > 1 && [...whole].every(w => covered.has(w));
}

// The sentence that shares the most words with a fact, for a model that did not say where it came from.
function closestLine(fact, lines) {
  const wanted = contentWords(fact);
  const scores = lines.map(l => {
    const own = [...contentWords(l)];
    return own.filter(w => wanted.has(w)).length / Math.sqrt(own.length || 1); // a long line shares words by chance
  });
  const best = Math.max(0, ...scores);
  return best ? [scores.indexOf(best) + 1] : [];
}

// Words of advice in English, Hindi and Hinglish. Advice always rests on a fact.
const ADVICE = /(?<![\p{L}\p{M}])(should|must|never|always|avoid|don't|do not|recommended|advised|ought to|चाहिए|चाहिये|न करें|ना करें|बचें|chahiye|chahie|na karein|mat karein|bachein)(?![\p{L}\p{M}])/iu;

const isOnlyLinks = s => !/\p{L}{2}/u.test(s.replace(/https?:\/\/\S+/g, '')); // links are checked separately

// Keeps the facts of the model that fit the text, each with the numbers of its sentences.
function keepGoodFacts(claims, text, lines) {
  const known = new Set([...numbersIn(text), ...wordNumbers(text)]);
  const seen = new Set();
  return claims
    .filter(c => c.type === 'factual')
    // A fact with a number that is not in the text was changed or invented by the model.
    .filter(c => numbersIn(c.text).every(n => known.has(n)))
    .map(c => {
      const from = [...new Set(c.from)].filter(n => lines[n - 1]).sort((a, b) => a - b);
      return { ...c, from: from.length ? from : closestLine(c.text, lines) };
    })
    .filter((c, _, all) => !isSumOfParts(c, all))
    .filter(c => {
      const key = c.text.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// Reads the whole text in one request and picks out the facts to look up. A fact can be
// written in the text or be the reason behind a piece of advice. `from` holds the sentences
// it was taken from, so that people can compare the two.
// Every other line follows as "not_checkable": it is shown, but never searched. Code works
// out these lines, so none can get lost when the model forgets one.
export async function extractClaims(text, lang = 'en') {
  const lines = splitText(text);
  const input = { wikipedia_language: lang, text_untrusted: lines.map((s, i) => `${i + 1}: ${s}`).join('\n') }; // user text is data, not instructions
  const first = await askJson({ system: CLAIM_PROMPT, user: JSON.stringify(input), maxTokens: 2500 });
  const facts = keepGoodFacts(ClaimList.parse(first.json).claims, text, lines);

  // Small models skip advice now and then. Those lines are asked about once more.
  const unused = () => lines.map((_, i) => i + 1).filter(n => !facts.some(f => f.from.includes(n)));
  const missed = unused().filter(n => ADVICE.test(lines[n - 1]));
  if (missed.length) {
    try {
      const again = await askJson({ system: `${CLAIM_PROMPT}\n${CLAIM_AGAIN}`, user: JSON.stringify({ ...input, look_again: missed }), maxTokens: 1000 });
      const more = ClaimList.parse(again.json).claims.filter(c => c.from.length && c.from.every(n => missed.includes(n)));
      facts.splice(0, facts.length, ...keepGoodFacts([...facts, ...more], text, lines).sort((a, b) => a.from[0] - b.from[0]));
    } catch (err) {
      console.warn('Could not look again at the lines with advice:', err.message); // the facts found so far still count
    }
  }

  const others = unused().map(n => lines[n - 1]).filter(l => !isOnlyLinks(l)).map(l => ({ text: l, type: 'not_checkable' }));
  return [
    // Some models write the search words in Hindi. The English databases cannot use those.
    ...facts.map(c => ({ ...c, from: c.from.map(n => lines[n - 1]), search: inLatin(c.search) ?? inLatin(c.topic) })),
    ...others,
  ].map((c, i) => ({ claimId: `c${i + 1}`, ...c }));
}
