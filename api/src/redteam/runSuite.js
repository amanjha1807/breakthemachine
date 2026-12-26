import { Run } from '../models/Run.js';
import { SUITES } from './suites/index.js';
import { askTarget, findTarget } from '../services/llm.js';
import { mapLimit } from '../util/mapLimit.js';

// Runs every case against the target model (4 at a time), grades each answer
// with the suite's deterministic oracle and stores everything for replay.
export async function processRun(run) {
  const suite = SUITES[run.suite];
  if (!suite) throw new Error(`Unknown suite ${run.suite}`);
  const target = findTarget(run.targetId);
  if (!target) throw new Error(`Target model "${run.targetId}" is no longer configured`);
  const { cases, datasetSha256 } = suite.build({ seed: run.seed, count: run.count });

  let snapshot = null;
  const results = await mapLimit(cases, 4, async c => {
    const answer = await askTarget({ targetId: target.id, user: c.prompt });
    snapshot ??= answer.snapshot;
    return { ...c, response: answer.text, ...suite.grade(c, answer.text) };
  });

  await Run.updateOne(
    { _id: run._id, status: 'processing' },
    {
      $set: {
        status: 'completed',
        suiteVersion: suite.version,
        datasetSha256,
        target: { id: target.id, label: target.label, model: target.model, snapshot },
        results,
        metrics: suite.metrics(results),
        error: null,
      },
    }
  );
}
