import mongoose from 'mongoose';

const { Schema, Types } = mongoose;

// A model that a user connected themselves. Only that user can see or test it.
const connectedModelSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    label: { type: String, required: true, maxlength: 60 },
    baseUrl: { type: String, required: true, maxlength: 500 },
    model: { type: String, required: true, maxlength: 200 },
    sealedKey: { type: String, default: null, select: false }, // see util/secretBox.js
  },
  { timestamps: true }
);
connectedModelSchema.index({ userId: 1, label: 1 }, { unique: true });

export const ConnectedModel = mongoose.model('ConnectedModel', connectedModelSchema);
