import mongoose from 'mongoose';

const { Schema, Types } = mongoose;

const messageSchema = new Schema(
  {
    role: { type: String, enum: ['user', 'guide'], required: true },
    text: { type: String, required: true },
    en: { type: String, default: undefined }, // the English version of a Hindi or Hinglish message, never shown
    lang: { type: String, default: undefined }, // language of the guide's message
    sources: { type: [Schema.Types.Mixed], default: undefined }, // knowledge-base sections used
    runs: { type: [String], default: undefined }, // red-team runs started or shown
    options: { type: [String], default: undefined }, // suggested replies
    connect: { type: Boolean, default: undefined }, // show the form that connects a new model
    steps: { type: [String], default: undefined }, // what the workflow did
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

// One conversation with the AI guide per user.
const guideChatSchema = new Schema({
  userId: { type: Types.ObjectId, ref: 'User', required: true, unique: true },
  messages: { type: [messageSchema], default: [] },
  pending: { type: Schema.Types.Mixed, default: null }, // a question the guide is waiting on, see guide/graph.js
  // Messages answered with the server's own AI model on this day (UTC). Kept when
  // the chat is cleared, so clearing is not a way around the limit.
  usage: { day: { type: String, default: '' }, count: { type: Number, default: 0 } },
  // MongoDB deletes the chat 7 days after the last message.
  expiresAt: { type: Date, required: true },
});
guideChatSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GuideChat = mongoose.model('GuideChat', guideChatSchema);
