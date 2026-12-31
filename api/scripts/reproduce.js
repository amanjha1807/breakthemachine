// Re-checks every exported red-team run offline. No API key, no cost.
//   node scripts/reproduce.js runs
// For each runs/*.json it confirms that:
//   1. the same seed regenerates exactly the same prompts,
//   2. the dataset file has the same SHA-256 as when the run was made,
//   3. re-grading the stored answers gives exactly the published metrics.
import fs from 'node:fs';
import path from 'node:path';
import { verifyReplay } from '../src/redteam/replay.js';

const dir = process.argv[2] ?? 'runs';
if (!fs.existsSync(dir)) {
  console.error(`No folder "${dir}". Export runs from the dashboard into it first.`);
  process.exit(1);
}
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
if (files.length === 0) {
  console.error(`No .json files in "${dir}".`);
  process.exit(1);
}

let allOk = true;
for (const f of files) {
  let run;
  try {
    run = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  } catch {
    run = null;
  }
  const { ok, problems } = verifyReplay(run);
  allOk &&= ok;
  console.log(`${ok ? 'REPRODUCED' : 'MISMATCH  '}  ${f}  ${run?.kind === 'rates' ? 'catch rate and break rate' : `suite=${run?.suite} seed=${run?.seed}`} model=${run?.target?.snapshot ?? '?'}`);
  for (const p of problems.slice(0, 5)) console.log(`    - ${p}`);
}

console.log(allOk ? '\nAll runs reproduced.' : '\nSome runs did not reproduce.');
process.exit(allOk ? 0 : 1);
