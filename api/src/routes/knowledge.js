import { Router } from 'express';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { KnowledgeDoc } from '../models/KnowledgeDoc.js';
import { FactCheckUse } from '../models/FactCheckUse.js';
import { dailyQuota } from '../middleware/quota.js';
import { config } from '../config.js';
import { replyLang } from '../replyLanguage.js';
import { judgeConfigured } from '../services/llm.js';
import { FactCheck, KnowledgeUpload, KnowledgeSearch } from '../schemas.js';
import { extractPages, UnsupportedFile, ACCEPTED } from '../rag/extract.js';
import { chunkPages } from '../rag/chunk.js';
import { loadKnowledge } from '../rag/knowledge.js';
import { embedPassages, VECTOR_MODEL } from '../rag/vectors.js';
import { checkFact } from '../rag/factCheck.js';

const router = Router();
router.use(authenticate);

const MAX_BYTES = 10 * 1024 * 1024; // per file
const MAX_DOCS = 50; // per user
const MAX_CHARS = 2_000_000; // extracted text per file

const listFields = 'name kind bytes pages chars createdAt';
const withCount = d => ({ ...d, passages: d.passageCount ?? undefined });

router.get('/', async (req, res, next) => {
  try {
    const items = await KnowledgeDoc.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(req.userId) } },
      { $sort: { createdAt: -1 } },
      { $project: { name: 1, kind: 1, bytes: 1, pages: 1, chars: 1, createdAt: 1, passageCount: { $size: '$chunks' } } },
    ]);
    res.json({ items: items.map(withCount), limits: { maxBytes: MAX_BYTES, maxDocs: MAX_DOCS, accepted: ACCEPTED } });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = KnowledgeUpload.parse(req.body);
    if ((await KnowledgeDoc.countDocuments({ userId: req.userId })) >= MAX_DOCS) {
      return res.status(409).json({ error: `Your knowledge base is full (${MAX_DOCS} documents). Delete one first.` });
    }
    let name = body.name;
    let buffer;
    if ('text' in body) {
      buffer = Buffer.from(body.text, 'utf8');
      if (!/\.[a-z0-9]+$/i.test(name)) name = `${name}.txt`;
    } else {
      buffer = Buffer.from(body.contentBase64, 'base64');
    }
    if (buffer.length > MAX_BYTES) return res.status(413).json({ error: 'File is larger than 10 MB.' });

    let extracted;
    try {
      extracted = await extractPages(name, buffer);
    } catch (err) {
      if (err instanceof UnsupportedFile) return res.status(400).json({ error: err.message });
      return res.status(400).json({ error: 'This file could not be read. It may be damaged or password-protected.' });
    }
    const chars = extracted.pages.reduce((s, p) => s + p.text.length, 0);
    if (chars > MAX_CHARS) return res.status(413).json({ error: 'This file has more than 2 million characters of text. Split it into smaller files.' });
    const chunks = chunkPages(extracted.pages, { rows: extracted.rows });
    if (!chunks.length) return res.status(400).json({ error: 'No readable text found in this file.' });

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    try {
      const doc = await KnowledgeDoc.create({
        userId: req.userId, name, kind: extracted.kind, bytes: buffer.length,
        pages: extracted.kind === 'pdf' ? extracted.pages.length : 1, chars, sha256, chunks,
        vectors: embedPassages(chunks), vectorModel: VECTOR_MODEL,
      });
      res.status(201).json({ id: doc.id, name, kind: doc.kind, pages: doc.pages, chars, passages: chunks.length });
    } catch (err) {
      if (err?.code === 11000) return res.status(409).json({ error: 'This file is already in your knowledge base.' });
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// Try the retriever directly: which passages would be used as evidence?
router.post('/search', async (req, res, next) => {
  try {
    const { q, docId } = KnowledgeSearch.parse(req.body);
    const kb = await loadKnowledge(req.userId, { docId });
    res.json({ documents: kb.documents, passages: kb.passages, results: kb.evidence(q, 5) });
  } catch (err) {
    next(err);
  }
});

// Is this fact true according to my documents? If not, what is right?
router.post('/check', dailyQuota(FactCheckUse, config.DAILY_FACT_CHECKS_PER_USER), async (req, res, next) => {
  try {
    const { text, docId } = FactCheck.parse(req.body);
    if (!judgeConfigured()) return res.status(400).json({ error: 'The judge model is not set up yet, so facts cannot be checked. Searching works without it.' });
    const kb = await loadKnowledge(req.userId, { docId });
    if (!kb.passages) return res.status(400).json({ error: 'Your knowledge base is empty. Add documents first.' });
    await FactCheckUse.create({ userId: req.userId }); // only counted: the text is not kept
    res.json(await checkFact(text, kb, { replyLang: replyLang(req) }));
  } catch (err) {
    // What went wrong at the AI provider, in plain words.
    if (err.userMessage) return res.status(502).json({ error: err.userMessage });
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const doc = await KnowledgeDoc.findOne({ _id: req.params.id, userId: req.userId }).select(`${listFields} chunks`).lean();
    if (!doc) return res.status(404).json({ error: 'Not found' });
    res.json({ ...doc, passages: doc.chunks.length, chunks: doc.chunks.slice(0, 50) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const r = await KnowledgeDoc.deleteOne({ _id: req.params.id, userId: req.userId });
    if (!r.deletedCount) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
