import mongoose from 'mongoose';

const { Schema, Types } = mongoose;

// Counts the facts a user checked against their documents, for the daily limit. The fact
// and the result are not stored. MongoDB deletes each entry after two days.
const factCheckUseSchema = new Schema({
  userId: { type: Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now, expires: 2 * 24 * 60 * 60 },
});
factCheckUseSchema.index({ userId: 1, createdAt: -1 });

export const FactCheckUse = mongoose.model('FactCheckUse', factCheckUseSchema);
