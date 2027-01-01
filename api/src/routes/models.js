import { Router } from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../middleware/auth.js';
import { ModelAddress, ModelConnect } from '../schemas.js';
import { ConnectedModel } from '../models/ConnectedModel.js';
import { config } from '../config.js';
import { cleanModelUrl } from '../net/modelUrl.js';
import { UnsafeUrlError } from '../net/safeFetch.js';
import { findLocalPrograms, listModels, tryTarget } from '../services/llm.js';
import { connectedId, listTargets } from '../services/targets.js';
import { seal } from '../util/secretBox.js';

const MAX_PER_USER = 10;

const router = Router();
router.use(authenticate);

// Each of these calls makes the server contact another one, so limit them per user.
const perUser = limit => rateLimit({
  windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => req.userId,
  message: { error: 'Too many connection attempts. Wait 15 minutes and try again.' },
});
const limiter = perUser(40);
const localLimiter = perUser(60);

// 422, never the provider's own status: a 401 here must not look like an expired sign-in.
const providerProblem = (res, err) => res.status(422).json({ error: err.userMessage ?? 'The model could not be reached.' });

function cleanAddress(baseUrl) {
  try {
    return cleanModelUrl(baseUrl, { allowLocal: config.allowLocalModels });
  } catch (err) {
    if (err instanceof UnsafeUrlError) err.status = 400;
    throw err;
  }
}

// API keys are never sent back, not even in part.
const publicModel = m => ({ id: connectedId(m), label: m.label, model: m.model, baseUrl: m.baseUrl, createdAt: m.createdAt });

router.get('/', async (req, res, next) => {
  try {
    const items = await ConnectedModel.find({ userId: req.userId }).sort({ createdAt: 1 }).lean();
    const shared = (await listTargets(req.userId)).filter(t => !t.mine);
    res.json({ items: items.map(publicModel), shared, allowLocal: config.allowLocalModels, max: MAX_PER_USER });
  } catch (err) {
    next(err);
  }
});

// Programs such as Ollama that are running on this computer, with their models.
// The addresses are fixed, and a public server never looks.
router.get('/local', localLimiter, async (req, res, next) => {
  try {
    res.json({ programs: config.allowLocalModels ? await findLocalPrograms() : [] });
  } catch (err) {
    next(err);
  }
});

// The models a provider offers for this key, so nobody has to know the exact name.
router.post('/available', limiter, async (req, res, next) => {
  try {
    const { baseUrl, apiKey } = ModelAddress.parse(req.body);
    const address = cleanAddress(baseUrl);
    try {
      res.json({ models: await listModels({ baseUrl: address, apiKey }) });
    } catch (err) {
      providerProblem(res, err);
    }
  } catch (err) {
    next(err);
  }
});

// Sends one short question first, and saves the model only if it is reachable.
router.post('/', limiter, async (req, res, next) => {
  try {
    const { baseUrl, apiKey, model, label } = ModelConnect.parse(req.body);
    const doc = { userId: req.userId, label: label || model.slice(0, 60), baseUrl: cleanAddress(baseUrl), model };
    if ((await ConnectedModel.countDocuments({ userId: req.userId })) >= MAX_PER_USER) {
      return res.status(409).json({ error: `You can connect up to ${MAX_PER_USER} models. Remove one first.` });
    }
    const taken = `You already have a model called "${doc.label}". Choose another display name.`;
    if (await ConnectedModel.exists({ userId: req.userId, label: doc.label })) return res.status(409).json({ error: taken });

    let reply = null;
    let warning = null;
    try {
      reply = (await tryTarget({ baseUrl: doc.baseUrl, model, apiKey })).text.trim().slice(0, 300);
      if (!reply) warning = 'The model is reachable, but its test answer was empty. Try a small run first.';
    } catch (err) {
      // Being told to slow down means the address and key were accepted.
      if (err.status !== 429) return providerProblem(res, err);
      warning = `${err.userMessage} The model is saved, but it has not answered a question yet.`;
    }
    try {
      const saved = await ConnectedModel.create({ ...doc, sealedKey: apiKey ? seal(apiKey, config.JWT_SECRET, req.userId) : null });
      res.status(201).json({ ...publicModel(saved), reply, warning });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ error: taken });
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// Finished runs keep their results. Runs still waiting for this model will fail.
router.delete('/:id', async (req, res, next) => {
  try {
    const id = req.params.id.replace(/^my-/, '');
    const { deletedCount } = mongoose.isValidObjectId(id) ? await ConnectedModel.deleteOne({ _id: id, userId: req.userId }) : { deletedCount: 0 };
    if (!deletedCount) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
