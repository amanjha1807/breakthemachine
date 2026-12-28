import { contentWords as words } from '../util/text.js';
import { Bm25Index } from '../rag/bm25.js';

// Splits a page into overlapping chunks that start and end on whole words.
function chunk(text, { size = 700, step = 500, maxChunks = 200 } = {}) {
  const chunks = [];
  for (let i = 0; i < text.length && chunks.length < maxChunks; i += step) {
    let part = text.slice(i, i + size);
    if (i > 0) part = part.replace(/^\S*\s+/, '');
    if (i + size < text.length) part = part.replace(/\s+\S*$/, '');
    chunks.push(part);
  }
  return chunks;
}

// The chunks of a web page that share the most words with the claim.
export function topPassages(claim, text, { keep = 3, ...size } = {}) {
  const claimWords = words(claim);
  return chunk(text, size)
    .map((t, i) => {
      let score = 0;
      for (const w of words(t)) if (claimWords.has(w)) score++;
      return { id: `p${i + 1}`, text: t, score };
    })
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, keep);
}

// The opening of an encyclopedia article, then its best chunks for the claim.
// The opening is always kept because it states the key facts, often in other
// words than the claim. BM25 favours chunks with the claim's rarer words, so the
// article's own subject, which is in nearly every chunk, does not decide.
export function articlePassages(claim, text, { keep = 4 } = {}) {
  const [lead, ...rest] = chunk(text, { maxChunks: 400 });
  if (!lead) return [];
  const best = new Bm25Index(rest.map(t => ({ text: t }))).search(claim, { k: keep - 1, minShared: 1 });
  return [lead, ...best.map(r => r.passage.text)];
}
