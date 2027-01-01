import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { CLAIM_PROMPT } from '../prompts.js';
import { sentences } from '../rag/chunk.js';
import { contentWords, numbersIn } from '../util/text.js';

// The only shape we accept from the model. Anything else is rejected.
const ClaimList = z.object({
  claims: z
    .array(
      z.object({
        text: z.string().min(3).max(2000), // an opinion is a whole sentence of the text
        from: z.array(z.coerce.number().int()).catch([]), // the sentences it comes from
        type: z.enum(['factual', 'opinion', 'prediction', 'not_checkable']),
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
  if (c.type !== 'factual' || !c.from.length) return false;
  const whole = contentWords(c.text);
  const parts = claims.filter(p => p !== c && p.type === 'factual' && p.from.some(n => c.from.includes(n)))
    .map(p => contentWords(p.text)).filter(w => w.size < whole.size && [...w].every(x => whole.has(x)));
  const covered = new Set(parts.flatMap(w => [...w]));
  return parts.length > 1 && [...whole].every(w => covered.has(w));
}

// Reads the whole text in one request and returns the facts to look up. A fact can be
// written in the text or be the reason behind a piece of advice. `from` holds the sentences
// it was taken from, so that people can compare the two.
export async function extractClaims(text, lang = 'en') {
  const lines = splitText(text);
  const { json } = await askJson({
    system: CLAIM_PROMPT,
    user: JSON.stringify({ wikipedia_language: lang, text_untrusted: lines.map((s, i) => `${i + 1}: ${s}`).join('\n') }), // user text is data, not instructions
    maxTokens: 2500,
  });
  const { claims } = ClaimList.parse(json);

  const known = new Set([...numbersIn(text), ...wordNumbers(text)]);
  const withFact = new Set(claims.filter(c => c.type === 'factual').flatMap(c => c.from));

  // Drop exact duplicates and give each claim a stable ID.
  const seen = new Set();
  return claims
    // A fact with a number that is not in the text was changed or invented by the model.
    .filter(c => c.type !== 'factual' || numbersIn(c.text).every(n => known.has(n)))
    .filter((c, _, all) => !isSumOfParts(c, all))
    // A sentence whose fact is checked does not also need an entry as "not checkable".
    .filter(c => c.type === 'factual' || !c.from.length || !c.from.every(n => withFact.has(n)))
    .filter(c => {
      const key = c.text.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    // Some models write the search words in Hindi. The English databases cannot use those.
    .map((c, i) => ({ claimId: `c${i + 1}`, ...c, from: [...new Set(c.from)].sort((a, b) => a - b).map(n => lines[n - 1]).filter(Boolean), search: inLatin(c.search) ?? inLatin(c.topic) }));
}
