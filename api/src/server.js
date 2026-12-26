import { createApp } from './app.js';
import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { startWorker } from './jobs/worker.js';

await connectDb();

const server = createApp().listen(config.PORT, () => {
  console.log(`API and dashboard on http://localhost:${config.PORT}`);
});

// The worker runs in the same process by default. For more throughput, run a
// second copy with RUN_WORKER=true and set RUN_WORKER=false on the web copy.
const stopWorker =
  config.RUN_WORKER === 'true'
    ? startWorker({ concurrency: config.WORKER_CONCURRENCY })
    : () => {};

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  stopWorker();
  server.close(async () => {
    await disconnectDb();
    process.exit(0);
  });
  // Jobs cut off here are picked up again after their lock expires.
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
