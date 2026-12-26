import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { config } from './config.js';

// MONGODB_URI=memory starts a private MongoDB inside this process, saved to
// api/.data so data survives restarts. Good for laptops and demos: no Docker,
// no install. In production, set MONGODB_URI to a real server (e.g. Atlas free tier).
let embedded = null;

export async function connectDb() {
  let uri = config.MONGODB_URI;
  if (uri === 'memory') {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const dbPath = fileURLToPath(new URL('../.data/db', import.meta.url));
    fs.mkdirSync(dbPath, { recursive: true });
    embedded = await MongoMemoryServer.create({
      instance: { dbPath, storageEngine: 'wiredTiger', port: config.EMBEDDED_DB_PORT },
    });
    uri = embedded.getUri('btm');
    console.log(`Embedded MongoDB running (data in ${dbPath})`);
  }
  await mongoose.connect(uri);
}

export async function disconnectDb() {
  await mongoose.disconnect();
  if (embedded) await embedded.stop({ doCleanup: false });
}
