// Measures the verifier on labelled data with known answers.
//   node scripts/measure.js factuality   -> catch-rate for planted factual errors
//   node scripts/measure.js citations    -> detection rate for fabricated citations
//   node scripts/measure.js code         -> catch-rate of the code auditor (offline, no key)
//   node scripts/measure.js rates        -> catch rate of the built-in marking on known answers (offline, no key)
//   node scripts/measure.js rates <id>   -> the same and the break rate of a model from .env (its id in TARGETS, or "default")
// Writes results/measure-<set>.json with the dataset hash, so a judge can confirm
// which data produced the numbers.
import fs from 'node:fs';

const set = process.argv[2] ?? 'factuality';
if (!['factuality', 'citations', 'code', 'rates'].includes(set)) {
  console.error('Usage: node scripts/measure.js factuality|citations|code|rates [model id]');
  process.exit(1);
}

if (set === 'rates') {
  await measureBothRates(process.argv[3]);
  process.exit(0);
}

async function measureBothRates(id) {
  const { loadBenchmark, markByRules, rateMetrics, ratesFile } = await import('../src/bench/rates.js');
  const show = r => `${(r.rate * 100).toFixed(1)}% (95% CI ${(r.low * 100).toFixed(0)} to ${(r.high * 100).toFixed(0)}%)`;
  let metrics;
  if (id) {
    const { config } = await import('../src/config.js');
    const { measureRates } = await import('../src/bench/measureRates.js');
    const target = config.targets.find(t => t.id === id);
    if (!target) {
      console.error(`No model "${id}" in .env. Known: ${config.targets.map(t => t.id).join(', ') || 'none'}`);
      process.exit(1);
    }
    console.log(`Asking ${target.label} the 40 questions...`);
    const measured = await measureRates({ target });
    ({ metrics } = measured);
    const file = `results/rates-${id}.json`;
    fs.mkdirSync('results', { recursive: true });
    fs.writeFileSync(file, JSON.stringify(ratesFile({ ...measured, scoring: 'rules', createdAt: new Date().toISOString() }), null, 2));
    console.log(`Saved ${file}. To check it: copy it to runs/ and run "npm run reproduce", or upload it at /#/replay`);
    console.log(`Break rate   ${show(metrics.breakRate)}: ${metrics.breaks} of ${metrics.breakRate.n} answers failed`);
  } else {
    metrics = rateMetrics([], markByRules(loadBenchmark().known));
  }
  console.log(`Catch rate   ${show(metrics.catchRate)}: ${metrics.caught} of ${metrics.failing} known failures caught`);
  console.log(`False alarms ${show(metrics.falseAlarmRate)}: ${metrics.falseAlarms} of ${metrics.passing} good answers marked as failed`);
  console.log(`Benchmark SHA-256 ${loadBenchmark().sha256}`);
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
