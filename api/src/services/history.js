import { Check } from '../models/Check.js';
import { CodeAudit } from '../models/CodeAudit.js';
import { DeletedUse } from '../models/DeletedUse.js';
import { Run } from '../models/Run.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// What one user used of a daily limit in the last 24 hours, deleted items included.
export async function usedInDay(Model, userId) {
  const mine = { userId, createdAt: { $gte: new Date(Date.now() - DAY_MS) } };
  const [kept, deleted] = await Promise.all([
    Model.countDocuments(mine),
    DeletedUse.countDocuments({ ...mine, kind: Model.modelName }),
  ]);
  return kept + deleted;
}

// Removes runs or audits for good. The filter must name the owner. Returns how many.
export async function removeItems(Model, filter) {
  const items = await Model.find(filter).select('userId createdAt').lean();
  if (!items.length) return 0;
  // Noted first: if the delete then fails, the limit counts too much, never too little.
  const today = items.filter(x => x.createdAt > new Date(Date.now() - DAY_MS));
  if (today.length) await DeletedUse.insertMany(today.map(x => ({ userId: x.userId, kind: Model.modelName, createdAt: x.createdAt })));
  return (await Model.deleteMany({ _id: { $in: items.map(x => x._id) } })).deletedCount;
}

// Wipes the content of checks at once. The empty record stays until its TTL so the
// daily limit still counts it.
export async function removeChecks(filter) {
  const r = await Check.updateMany({ ...filter, status: { $ne: 'deleted' } }, {
    $set: { status: 'deleted', text: '[deleted]', claims: [], citations: [], summary: null },
  });
  return r.matchedCount;
}

// Every test, check and audit of one user. Documents, connected models and the
// guide's chat are not history and stay.
export async function clearHistory(userId) {
  const counts = await Promise.all([removeItems(Run, { userId }), removeChecks({ userId }), removeItems(CodeAudit, { userId })]);
  return counts.reduce((a, b) => a + b, 0);
}
