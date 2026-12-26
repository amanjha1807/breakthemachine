import { KnowledgeDoc } from '../models/KnowledgeDoc.js';
import { Bm25Index } from './bm25.js';

// Builds a search index over one user's documents. Only that user's files are
// ever loaded, so one person's documents can never be cited for someone else.
export async function loadKnowledge(userId) {
  const docs = await KnowledgeDoc.find({ userId }).select('name kind chunks').lean();
  const passages = docs.flatMap(d => d.chunks.map(c => ({ docId: String(d._id), docName: d.name, page: c.page, i: c.i, text: c.text })));
  const index = new Bm25Index(passages);
  return {
    documents: docs.length,
    passages: passages.length,
    // Evidence in the same shape as Wikipedia evidence, so the judge and the
    // safety rules treat both the same way.
    evidence(claim, k = 4) {
      return index.search(claim, { k }).map(({ passage: p, score }, n) => ({
        id: `d${n + 1}`,
        kind: 'document',
        url: null,
        title: p.page ? `${p.docName} · page ${p.page}` : p.docName,
        snippet: p.text,
        docId: p.docId,
        page: p.page,
        score: Math.round(score * 100) / 100,
        retrievedAt: new Date().toISOString(),
      }));
    },
  };
}
