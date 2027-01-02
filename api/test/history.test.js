import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeletedUse } from '../src/models/DeletedUse.js';
import { Run } from '../src/models/Run.js';
import { removeItems, usedInDay } from '../src/services/history.js';

const hoursAgo = h => new Date(Date.now() - h * 60 * 60 * 1000);
const finds = items => vi.spyOn(Run, 'find').mockReturnValue({ select: () => ({ lean: async () => items }) });

afterEach(() => vi.restoreAllMocks());

describe('deleting from the history', () => {
  it('does not give back the daily limit', async () => {
    vi.spyOn(Run, 'countDocuments').mockResolvedValue(2);
    const deleted = vi.spyOn(DeletedUse, 'countDocuments').mockResolvedValue(3);
    expect(await usedInDay(Run, 'u1')).toBe(5);
    expect(deleted.mock.calls[0][0]).toMatchObject({ userId: 'u1', kind: 'Run' });
  });

  it('notes only items of the last day, without their content, before they go', async () => {
    const recent = { _id: 'a', userId: 'u1', createdAt: hoursAgo(1) };
    finds([recent, { _id: 'b', userId: 'u1', createdAt: hoursAgo(30) }]);
    const note = vi.spyOn(DeletedUse, 'insertMany').mockResolvedValue([]);
    const gone = vi.spyOn(Run, 'deleteMany').mockResolvedValue({ deletedCount: 2 });
    expect(await removeItems(Run, { userId: 'u1' })).toBe(2);
    expect(note).toHaveBeenCalledWith([{ userId: 'u1', kind: 'Run', createdAt: recent.createdAt }]);
    expect(gone).toHaveBeenCalledWith({ _id: { $in: ['a', 'b'] } });
    expect(note.mock.invocationCallOrder[0]).toBeLessThan(gone.mock.invocationCallOrder[0]);
  });

  it('touches nothing when the item is not theirs', async () => {
    finds([]);
    const gone = vi.spyOn(Run, 'deleteMany');
    expect(await removeItems(Run, { _id: 'x', userId: 'u2' })).toBe(0);
    expect(gone).not.toHaveBeenCalled();
  });
});
