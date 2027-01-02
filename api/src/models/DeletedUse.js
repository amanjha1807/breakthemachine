import mongoose from 'mongoose';

const { Schema, Types } = mongoose;

// A deleted red-team run or code audit still counts for the daily limit, so deleting is
// not a way around it. Nothing about its content is kept. MongoDB removes each entry
// after two days.
const deletedUseSchema = new Schema({
  userId: { type: Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, required: true }, // the name of the model, such as 'Run'
  createdAt: { type: Date, required: true, expires: 2 * 24 * 60 * 60 }, // when the deleted item was started
});
deletedUseSchema.index({ userId: 1, kind: 1, createdAt: -1 });

export const DeletedUse = mongoose.model('DeletedUse', deletedUseSchema);
