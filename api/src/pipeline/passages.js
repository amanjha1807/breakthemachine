import { contentWords as words } from '../util/text.js';

// Splits a page into overlapping chunks and keeps the ones that share the most
// words with the claim. Simple and free; swap in BM25 or embeddings later.
export function topPassages(claim, text, { size = 700, step = 500, keep = 3, maxChunks = 200 } = {}) {
  const claimWords = words(claim);
  const chunks = [];
  for (let i = 0; i < text.length && chunks.length < maxChunks; i += step) {
    let chunk = text.slice(i, i + size);
    // Start and end on whole words, so passages never begin mid-word.
    if (i > 0) chunk = chunk.replace(/^\S*\s+/, '');
    if (i + size < text.length) chunk = chunk.replace(/\s+\S*$/, '');
    chunks.push(chunk);
  }
  return chunks
    .map((t, i) => {
      let score = 0;
      for (const w of words(t)) if (claimWords.has(w)) score++;
      return { id: `p${i + 1}`, text: t, score };
    })
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, keep);
}
