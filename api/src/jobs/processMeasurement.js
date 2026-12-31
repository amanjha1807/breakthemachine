import { Measurement } from '../models/Measurement.js';
import { measureRates } from '../bench/measureRates.js';
import { loadBenchmark } from '../bench/rates.js';
import { judgeProblem, unavailable } from '../redteam/runSuite.js';
import { findJudge, findTarget } from '../services/targets.js';

export async function processMeasurement(doc) {
  const m = doc.toObject();
  const save = set => Measurement.updateOne({ _id: m._id, status: 'processing' }, { $set: set });
  const target = await findTarget(m.targetId, m.userId);
  if (!target) throw unavailable(m.targetId, m.target?.label, 'Target model');
  // Checked first, so no question is asked when nobody can mark the answers.
  const judge = m.scoring === 'judge' ? await findJudge(m.judge?.id, m.userId) : null;
  if (m.scoring === 'judge' && !judge) throw unavailable(m.judge?.id, m.judge?.label, 'Judge model');

  // Answers from an earlier attempt count only if the benchmark is still the same.
  let answered = m.answered && m.benchmark?.sha256 === loadBenchmark().sha256 ? { results: m.results, target: m.target } : null;
  const measured = await measureRates({
    target,
    judge,
    answered,
    replyLang: m.replyLang,
    save: async asked => {
      answered = asked;
      await save({ ...asked, answered: true });
    },
  }).catch(err => { throw judge && answered ? judgeProblem(err, judge) : err; });
  await save({ ...measured, judge: measured.judge ?? undefined, answered: true, status: 'completed', error: null });
}
