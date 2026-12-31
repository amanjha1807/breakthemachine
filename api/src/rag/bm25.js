import { terms } from '../util/text.js';

// Okapi BM25 over passages. Free, offline, explainable, and it works for
// Hindi because terms() keeps Devanagari vowel signs inside words.
export class Bm25Index {
  constructor(passages, { k1 = 1.4, b = 0.75, words = terms } = {}) {
    this.k1 = k1;
    this.b = b;
    this.words = words; // how a text is cut into search terms
    this.passages = passages;
    this.docs = passages.map(p => {
      const tf = new Map();
      const t = words(p.text);
      for (const w of t) tf.set(w, (tf.get(w) ?? 0) + 1);
      return { tf, len: t.length };
    });
    this.avgLen = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(1, this.docs.length);
    this.df = new Map();
    for (const d of this.docs) for (const w of d.tf.keys()) this.df.set(w, (this.df.get(w) ?? 0) + 1);
  }

  get size() { return this.passages.length; }

  idf(w) {
    const n = this.docs.length;
    const df = this.df.get(w) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  // Top passages for the query. A passage must share enough distinct query
  // terms to count, so one common word cannot make an unrelated passage match.
  search(query, { k = 5, minShared } = {}) {
    const q = [...new Set(this.words(query))];
    if (!q.length || !this.docs.length) return [];
    const need = minShared ?? (q.length <= 2 ? 1 : 2);
    const scored = [];
    this.docs.forEach((d, i) => {
      let score = 0;
      let shared = 0;
      for (const w of q) {
        const f = d.tf.get(w);
        if (!f) continue;
        shared++;
        score += this.idf(w) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen)));
      }
      if (shared >= need) scored.push({ passage: this.passages[i], score, shared });
    });
    return scored.sort((a, b) => b.score - a.score).slice(0, k);
  }
}
