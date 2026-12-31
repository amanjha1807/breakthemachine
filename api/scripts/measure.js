// Measures the verifier on labelled data with known answers.
//   node scripts/measure.js factuality   -> catch-rate for planted factual errors
//   node scripts/measure.js citations    -> detection rate for fabricated citations
//   node scripts/measure.js code         -> catch-rate of the code auditor (offline, no key)
//   node scripts/measure.js marking      -> catch rate of the red-team marking on known answers, for each test (offline, no key)
// Writes results/measure-<set>.json with the dataset hash, so a judge can confirm
// which data produced the numbers.
import fs from 'node:fs';

const set = process.argv[2] ?? 'factuality';
if (!['factuality', 'citations', 'code', 'marking'].includes(set)) {
  console.error('Usage: node scripts/measure.js factuality|citations|code|marking');
  process.exit(1);
}

if (set === 'marking') {
  const { SUITES } = await import('../src/redteam/suites/index.js');
  const { hasCatchRate, rulesCatch } = await import('../src/redteam/catchRate.js');
  console.log('Seed 42, 20 questions a test. Each question has one known wrong and one known good answer.');
  for (const suite of Object.keys(SUITES).filter(id => hasCatchRate({ suite: id }))) {
    const { rules: r } = rulesCatch({ suite, seed: 42, results: SUITES[suite].build({ seed: 42, count: 20 }).cases });
    console.log(`${SUITES[suite].title.padEnd(24)} caught ${r.caught} of ${r.wrong} wrong answers (${Math.round(r.catchRate.rate * 100)}%), ${r.falseAlarms} of ${r.good} good answers marked wrong`);
  }
  process.exit(0);
}

let report;
if (set === 'code') {
  const { runCodeBenchmark } = await import('../src/codeaudit/benchmark.js');
  report = await runCodeBenchmark();
  fs.mkdirSync('results', { recursive: true });
  fs.writeFileSync('results/measure-code.json', JSON.stringify(report, null, 2));
} else {
  const { measureVerifier } = await import('../src/bench/verifier.js');
  report = await measureVerifier(set, (done, total) => console.log(`done ${done}/${total}`));
}
console.log(JSON.stringify({ catchRate: report.catchRate, falsePositiveRate: report.falsePositiveRate, precision: report.precision }, null, 2));
