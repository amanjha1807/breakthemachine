import { KnowledgeDoc } from '../models/KnowledgeDoc.js';
import { HybridIndex } from './hybrid.js';
import { embedPassages, passageText, splitVectors, VECTOR_MODEL } from './vectors.js';

// .lean() returns MongoDB's own type for bytes.
const toBuffer = v => (v?._bsontype === 'Binary' ? Buffer.from(v.buffer.subarray(0, v.position)) : v);

// The stored vectors of a document. Documents that were added before there were vectors,
// or with another vector model, get new ones here, once.
async function vectorsOf(doc) {
  const stored = toBuffer(doc.vectors);
  if (stored && doc.vectorModel === VECTOR_MODEL) return splitVectors(stored);
  const vectors = embedPassages(doc.chunks);
  await KnowledgeDoc.updateOne({ _id: doc._id }, { $set: { vectors, vectorModel: VECTOR_MODEL } });
  return splitVectors(vectors);
}

// Builds a search index over one user's documents, or one of them. Only that user's files
// are ever loaded, so one person's documents can never be cited for someone else.
export async function loadKnowledge(userId, { docId } = {}) {
  const docs = await KnowledgeDoc.find({ userId, ...(docId ? { _id: docId } : {}) }).select('name chunks vectors vectorModel').lean();
  const passages = docs.flatMap(d => d.chunks.map(c => ({ docId: String(d._id), docName: d.name, page: c.page, i: c.i, heading: c.heading, text: c.text })));
  const index = new HybridIndex(passages, (await Promise.all(docs.map(vectorsOf))).flat());
  return {
    documents: docs.length,
    passages: passages.length,
    texts: () => passages.map(p => p.text),
    // Evidence in the same shape as Wikipedia evidence, so the judge and the
    // safety rules treat both the same way.
    evidence(queries, k = 5) {
      return index.search(queries, { k }).map(({ passage: p, similarity, foundBy }, n) => ({
        id: `d${n + 1}`,
        kind: 'document',
        url: null,
        title: p.page ? `${p.docName} · page ${p.page}` : p.docName,
        snippet: passageText(p),
        docId: p.docId,
        page: p.page,
        similarity: Math.round(similarity * 100) / 100,
        foundBy,
        retrievedAt: new Date().toISOString(),
      }));
    },
  };
}
