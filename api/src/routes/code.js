import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../middleware/auth.js';
import { dailyQuota } from '../middleware/quota.js';
import { CodeAudit } from '../models/CodeAudit.js';
import { removeItems } from '../services/history.js';
import { CodeAuditCreate, GithubImport } from '../schemas.js';
import { importGithub, GithubError } from '../codeaudit/project/github.js';
import { languageOf, skipReason, safePath } from '../codeaudit/project/files.js';
import { auditCode } from '../codeaudit/audit.js';
import { config } from '../config.js';
import { codeReplyLang } from '../replyLanguage.js';
import { judgeConfigured } from '../services/llm.js';
import { scanLanguage } from '../codeaudit/teach.js';
import { detectLanguage } from '../../public/js/detectLanguage.js';
import { riskScore } from '../codeaudit/agent/agent.js';

const router = Router();
router.use(authenticate);

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const own = req => (mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id, userId: req.userId } : null);

// Static scanning takes milliseconds, so the audit runs in the request.
// The code is parsed and pattern-matched, never executed.
const EXT = { javascript: 'js', typescript: 'ts', python: 'py' };

// Imports a GitHub repository's source files so the user can review the list before auditing.
router.post('/github', async (req, res, next) => {
  try {
    const { url, branch } = GithubImport.parse(req.body);
    res.json(await importGithub(url, { branch }));
  } catch (err) {
    if (err instanceof GithubError) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// A pasted snippet with the quick scan runs in the request (milliseconds).
// Projects and AI-agent audits are queued; the dashboard polls and shows progress.
router.post('/audits', dailyQuota(CodeAudit, config.DAILY_AUDITS_PER_USER), async (req, res, next) => {
  try {
    const body = CodeAuditCreate.parse(req.body);
    const { mode } = body;
    if (mode !== 'static' && !judgeConfigured()) return res.status(503).json({ error: 'This needs the judge model. See Settings.' });
    const expiresAt = new Date(Date.now() + RETENTION_MS);

    if (body.files) {
      const files = [];
      const skipped = [];
      const seen = new Set();
      for (const f of body.files) {
        const path = safePath(f.path);
        const why = skipReason(path, f.content.length);
        if (why || seen.has(path)) { skipped.push({ path, why: why ?? 'duplicate' }); continue; }
        seen.add(path);
        files.push({ path, language: languageOf(path), code: f.content });
      }
      if (!files.length) return res.status(400).json({ error: 'None of the files can be audited. Supported: JavaScript, TypeScript and Python.' });
      const doc = await CodeAudit.create({
        userId: req.userId, language: files[0].language, files, mode, replyLang: codeReplyLang(req), status: 'queued', expiresAt,
        source: { ...(body.source ?? { kind: 'upload' }), fileCount: files.length, skipped: skipped.length },
      });
      return res.status(202).json({ id: doc.id, status: doc.status, mode, files: files.length, skipped });
    }

    const { code } = body;
    const found = detectLanguage(code);
    const language = found ?? 'other'; // what the user sees
    const scanAs = scanLanguage(found);
    const files = [{ path: `snippet.${EXT[found] ?? 'txt'}`, language: scanAs, code }];
    if (mode !== 'static') {
      const doc = await CodeAudit.create({ userId: req.userId, language, code, files, mode, replyLang: codeReplyLang(req), status: 'queued', source: { kind: 'paste' }, expiresAt });
      return res.status(202).json({ id: doc.id, status: doc.status, mode });
    }
    const report = await auditCode(code, scanAs, { aiReview: body.aiReview });
    report.risk = { before: riskScore(report.findings), after: null };
    report.findings = report.findings.map(f => ({ ...f, file: files[0].path }));
    report.fileStats = [{ path: files[0].path, language, lines: code.split('\n').length, summary: report.summary, risk: report.risk.before }];
    const doc = await CodeAudit.create({ userId: req.userId, language, code, files, mode, status: 'completed', source: { kind: 'paste' }, ...report, expiresAt });
    res.status(201).json({ id: doc.id, ...report, createdAt: doc.createdAt });
  } catch (err) {
    next(err);
  }
});

router.get('/audits', async (req, res, next) => {
  try {
    const items = await CodeAudit.find({ userId: req.userId })
      .sort({ createdAt: -1 })
      .limit(30)
      .select('language mode status summary scanners risk source createdAt')
      .lean();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.get('/audits/:id', async (req, res, next) => {
  try {
    const filter = own(req);
    const doc = filter && (await CodeAudit.findOne(filter).select('-userId').lean());
    if (!doc) return res.status(404).json({ error: 'Not found' });
    res.json(doc);
  } catch (err) {
    next(err);
  }
});

router.delete('/audits/:id', async (req, res, next) => {
  try {
    const filter = own(req);
    if (!filter || !(await removeItems(CodeAudit, filter))) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
