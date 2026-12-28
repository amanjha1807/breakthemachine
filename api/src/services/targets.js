import mongoose from 'mongoose';
import { config } from '../config.js';
import { ConnectedModel } from '../models/ConnectedModel.js';
import { open } from '../util/secretBox.js';

// The models a user can test: those the operator set in .env, which everyone
// sees, and those the user connected, which only they see.
const PREFIX = 'my-';
export const connectedId = doc => `${PREFIX}${doc._id}`;

export const publicTarget = t => ({ id: t.id, label: t.label, model: t.model, mine: Boolean(t.mine) });

export async function listTargets(userId) {
  const mine = await ConnectedModel.find({ userId }).sort({ createdAt: 1 }).lean();
  return [...config.targets, ...mine.map(m => ({ id: connectedId(m), label: m.label, model: m.model, mine: true }))].map(publicTarget);
}

// Everything needed to call one model, or null if this user has no such model.
export async function findTarget(id, userId) {
  const fixed = config.targets.find(t => t.id === id);
  if (fixed) return fixed;
  const docId = id.startsWith(PREFIX) ? id.slice(PREFIX.length) : '';
  if (!/^[a-f0-9]{24}$/.test(docId)) return null;
  const doc = await ConnectedModel.findOne({ _id: new mongoose.Types.ObjectId(docId), userId }).select('+sealedKey').lean();
  if (!doc) return null;
  let apiKey = '';
  try {
    if (doc.sealedKey) apiKey = open(doc.sealedKey, config.JWT_SECRET, userId);
  } catch {
    const err = new Error('Stored API key could not be decrypted');
    err.userMessage = `The saved API key for "${doc.label}" can no longer be read, because this server's JWT_SECRET changed. Remove the model and connect it again.`;
    err.permanent = true;
    throw err;
  }
  return { id, label: doc.label, baseUrl: doc.baseUrl, model: doc.model, apiKey, mine: true };
}
