import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { config } from './config.js';
import authRouter from './routes/auth.js';
import checksRouter from './routes/checks.js';
import citationsRouter from './routes/citations.js';
import modelsRouter from './routes/models.js';
import redteamRouter from './routes/redteam.js';
import replayRouter from './routes/replay.js';
import codeRouter from './routes/code.js';
import benchmarksRouter from './routes/benchmarks.js';
import dashboardRouter from './routes/dashboard.js';
import historyRouter from './routes/history.js';
import guideRouter from './routes/guide.js';
import knowledgeRouter from './routes/knowledge.js';
import { sourceStatus } from './services/sources.js';
import { judgeConfigured } from './services/llm.js';
import { eslintAvailable } from './codeaudit/eslint.js';
import { SUITES } from './redteam/suites/index.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  // Strict content policy: the dashboard loads only its own scripts and styles.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: config.isProd ? [] : null,
        },
      },
    })
  );
  app.use(cors({ origin: config.allowedOrigins }));
  // Document uploads need a bigger body (a 10 MB file is about 13.4 MB as base64).
  // Mounted before the general parser so only this route accepts large bodies.
  app.use('/api/v1/knowledge', express.json({ limit: '15mb' }), knowledgeRouter);
  // Project audits carry many files (up to 1.5 million characters).
  app.use('/api/v1/code', express.json({ limit: '6mb' }));
  app.use('/api/v1/replay', express.json({ limit: '5mb' }), replayRouter);
  // 128 kb fits 20,000 characters of code, or 12,000 Devanagari characters (3 bytes each in UTF-8).
  app.use(express.json({ limit: '128kb' }));

  app.get('/health', (req, res) => res.json({ ok: true }));
  // Readiness fails while the database is down, so the host stops sending traffic.
  app.get('/ready', (req, res) =>
    mongoose.connection.readyState === 1
      ? res.json({ ready: true })
      : res.status(503).json({ ready: false })
  );

  // What this server can do, so the dashboard can explain missing setup clearly.
  app.get('/api/v1/meta', async (req, res) => {
    res.json({
      judge: { configured: judgeConfigured(), model: config.JUDGE_MODEL || null },
      targets: config.targets.map(t => ({ id: t.id, label: t.label, model: t.model })),
      scanners: { rules: true, eslint: await eslintAvailable(), ai: judgeConfigured() },
      suites: Object.keys(SUITES).length,
      retentionDays: 7,
      evidenceSource: config.EVIDENCE_SOURCE,
      moreSources: sourceStatus(),
    });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/checks', checksRouter);
  app.use('/api/v1/citations', citationsRouter);
  app.use('/api/v1/models', modelsRouter);
  app.use('/api/v1/redteam', redteamRouter);
  app.use('/api/v1/guide', guideRouter);
  app.use('/api/v1/code', codeRouter);
  app.use('/api/v1/benchmarks', benchmarksRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/history', historyRouter);

  // Unknown API paths get JSON, not the dashboard page.
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // The dashboard: plain HTML, CSS and JavaScript, no build step.
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // One error handler for the whole API. Clients never see stack traces.
  app.use((err, req, res, next) => {
    if (err instanceof ZodError) {
      const { fieldErrors, formErrors } = err.flatten();
      return res.status(400).json({ error: 'Invalid input', details: { ...fieldErrors, ...(formErrors.length ? { request: formErrors } : {}) } });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(JSON.stringify({ event: 'unhandled_error', msg: err.message }));
    return res.status(500).json({ error: 'Internal error' });
  });

  return app;
}
