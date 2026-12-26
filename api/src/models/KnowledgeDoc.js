import mongoose from 'mongoose';

const { Schema, Types } = mongoose;

// A file the user added to their private knowledge base. Only its extracted
// text is stored, split into passages; the original file is not kept.
const chunkSchema = new Schema({ i: Number, page: { type: Number, default: null }, text: String }, { _id: false });

const knowledgeDocSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, maxlength: 200 },
    kind: { type: String, required: true },
    bytes: { type: Number, default: 0 },
    pages: { type: Number, default: 1 },
    chars: { type: Number, default: 0 },
    sha256: { type: String, required: true },
    chunks: { type: [chunkSchema], default: [] },
  },
  { timestamps: true }
);
knowledgeDocSchema.index({ userId: 1, sha256: 1 }, { unique: true });

export const KnowledgeDoc = mongoose.model('KnowledgeDoc', knowledgeDocSchema);
