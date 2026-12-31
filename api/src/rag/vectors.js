import { loadEmbedder } from '../guide/embed.js';

// The vector store. Every passage of a document becomes a vector: 256 numbers that stand
// for its meaning. They are made inside this server by the model in api/embeddings, so no
// text leaves it and no AI request is used, and MongoDB keeps them next to the passages.
export const VECTOR_MODEL = 'potion-base-8M';
const SIZE = 256;

let shared;
const embed = text => (shared ??= loadEmbedder())(text);

// The model knows English only. Hindi text has no useful vector, so it gets zeros and is
// found by its words.
const isLatin = text => (text.match(/[a-z]/gi) ?? []).length > (text.match(/[\u0900-\u097F]/g) ?? []).length;

// The heading says what the passage is about, so it is part of the meaning.
export const passageText = p => (p.heading ? `${p.heading}\n${p.text}` : p.text);

function toBytes(text) {
  if (!isLatin(text)) return new Int8Array(SIZE);
  return Int8Array.from(embed(text), x => Math.round(x * 127));
}

export function embedPassages(passages) {
  const all = new Int8Array(passages.length * SIZE);
  passages.forEach((p, i) => all.set(toBytes(passageText(p)), i * SIZE));
  return Buffer.from(all.buffer);
}

export const similarity = (a, b) => similarities(a, [toBytes(b)])[0];

// One Int8Array per passage.
export const splitVectors = bytes =>
  Array.from({ length: bytes.length / SIZE }, (_, i) => new Int8Array(bytes.buffer, bytes.byteOffset + i * SIZE, SIZE));

// The similarity of a question with every vector: 1 = the same meaning, 0 = unrelated.
export function similarities(question, vectors) {
  const q = toBytes(question);
  const length = Math.hypot(...q);
  return vectors.map(v => {
    let dot = 0;
    let sum = 0;
    for (let d = 0; d < SIZE; d++) { dot += q[d] * v[d]; sum += v[d] * v[d]; }
    return length && sum ? dot / (length * Math.sqrt(sum)) : 0;
  });
}
