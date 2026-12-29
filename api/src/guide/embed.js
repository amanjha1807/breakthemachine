import fs from 'node:fs';

// Turns English text into a vector, so that "make sure it isn't racist" can find
// the bias test without sharing a word with it. The model is potion-base-8M (MIT
// licence, see api/embeddings/README.md): one stored vector per word piece, and a
// text is the average of its pieces. That needs no GPU, no extra package, no
// download and no request to an AI provider.
const DIR = new URL('../../embeddings/', import.meta.url);

export function loadEmbedder(dir = DIR) {
  const vocab = new Map(fs.readFileSync(new URL('vocab.txt', dir), 'utf8').replace(/\r/g, '').split('\n').map((w, i) => [w, i]));
  const file = fs.readFileSync(new URL('vectors.bin', dir));
  // Rows of int8 numbers, one row per word piece. Then one float32 scale per row.
  const size = 256;
  const rows = file.length / (size + 4);
  const values = new Int8Array(file.buffer, file.byteOffset, rows * size);
  const scale = i => file.readFloatLE(rows * size + i * 4);

  // WordPiece: the longest known piece first, then the rest with a "##" in front.
  function pieces(word) {
    const ids = [];
    for (let at = 0; at < word.length;) {
      let end = word.length;
      let id;
      while (end > at && (id = vocab.get((at ? '##' : '') + word.slice(at, end))) === undefined) end--;
      if (id === undefined) return [];
      ids.push(id);
      at = end;
    }
    return ids;
  }

  return function embed(text) {
    const words = text.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
    const v = new Float32Array(size);
    for (const id of words.flatMap(pieces)) {
      const s = scale(id);
      for (let d = 0; d < size; d++) v[d] += values[id * size + d] * s;
    }
    const length = Math.hypot(...v) || 1;
    return v.map(x => x / length);
  };
}

export const similarity = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
