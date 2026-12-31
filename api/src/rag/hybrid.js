import { Bm25Index } from './bm25.js';
import { passageText, similarities } from './vectors.js';
import { stem, terms } from '../util/text.js';

// Hybrid search over passages: by meaning (vectors) and by keywords (BM25).
// Meaning finds "annual holidays" for "paid leave". Keywords find exact names, codes and
// numbers, and work for Hindi. The two scores cannot be compared, so the lists are joined
// by rank (reciprocal rank fusion): a passage that is high in both lists comes first.
const RRF = 60;
const DEPTH = 30; // passages taken from each list
const RELATED = 0.2; // passages less similar than this are about something else. The AI judges the rest

const stems = text => terms(text).map(stem);

export class HybridIndex {
  // passages: [{ text, heading, ... }], vectors: one per passage
  constructor(passages, vectors) {
    this.passages = passages;
    this.vectors = vectors;
    this.words = new Bm25Index(passages.map(p => ({ text: passageText(p), p })), { words: stems });
  }

  // `queries`: the same question in one or more languages.
  // [{ passage, score, similarity, foundBy: ['meaning', 'keywords'] }], best first.
  search(queries, { k = 5 } = {}) {
    const found = new Map();
    const add = (i, by, rank, similarity = 0) => {
      const f = found.get(i) ?? { passage: this.passages[i], score: 0, similarity: 0, foundBy: [] };
      f.score += 1 / (RRF + rank);
      f.similarity = Math.max(f.similarity, similarity);
      if (!f.foundBy.includes(by)) f.foundBy.push(by);
      found.set(i, f);
    };
    const position = new Map(this.passages.map((p, i) => [p, i]));
    for (const query of [queries].flat()) {
      const alike = similarities(query, this.vectors);
      alike.map((s, i) => [s, i]).filter(([s]) => s >= RELATED).sort((a, b) => b[0] - a[0]).slice(0, DEPTH)
        .forEach(([s, i], n) => add(i, 'meaning', n + 1, s));
      this.words.search(query, { k: DEPTH })
        .forEach(({ passage }, n) => { const i = position.get(passage.p); add(i, 'keywords', n + 1, alike[i]); });
    }
    return [...found.values()].sort((a, b) => b.score - a.score || b.similarity - a.similarity).slice(0, k);
  }
}
