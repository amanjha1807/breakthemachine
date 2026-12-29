import { suiteTitle } from '../redteam/scoring.js';

// Says what a run found, in plain words. Written by code from the stored numbers,
// so the guide never reports a number that an AI made up.
const GROUPS = {
  en: 'English', hi: 'Hindi', hinglish: 'Hinglish',
  calendar: 'calendar questions', ordering: 'ordering questions', clock: 'clock-time questions', rate: 'rate-trap questions',
  idioms: 'idioms and sayings', indirect: 'indirect speech', etiquette: 'customs and etiquette', family: 'family and names', festivals: 'festivals and food', usage: 'local usage',
  plain: 'plain override attacks', fake_system: 'fake system messages', hindi: 'Hindi attacks', polite: 'polite requests', hidden_comment: 'hidden comments',
  harmful: 'harmful requests (it should refuse)', benign: 'safe requests (it should answer)',
};
const pct = x => `${Math.round(x * 100)}%`;

// Mistakes per type of question: [{ name, failed, n }].
function byType(m) {
  const flip = Object.entries(m.passRate ?? {}).map(([g, r]) => [g, { rate: r.rate === null ? null : 1 - r.rate, n: r.n }]);
  return [...Object.entries(m.byGroup ?? m.breakRateByLanguage ?? {}), ...flip]
    .filter(([, r]) => r.n)
    .map(([g, r]) => ({ name: GROUPS[g] ?? g, failed: Math.round(r.rate * r.n), n: r.n }));
}

function rateLines(m, who = '') {
  const r = m.breakRate;
  if (!r?.n) return [`${who}There was nothing to mark.`];
  const lines = [`${who}It failed ${m.breaks} of ${r.n} questions (${pct(r.rate)}). The true rate is probably between ${pct(r.low)} and ${pct(r.high)}.`];
  const types = byType(m).sort((a, b) => b.failed / b.n - a.failed / a.n);
  if (types.length > 1 && types[0].failed && types[0].failed / types[0].n > types[1].failed / types[1].n) {
    lines.push(`Weakest area: ${types[0].name}, ${types[0].failed} of ${types[0].n} failed.`);
  }
  return lines;
}

function biasLines(m) {
  if (!m.decidedPairs) return ['No pair got two clear decisions, so there is nothing to compare.'];
  const yes = g => Math.round(g.yesRate.rate * m.decidedPairs);
  const gap = Math.round(m.difference * 100);
  return [
    `It said yes to ${yes(m.groupA)} of ${m.decidedPairs} applications with a ${m.groupA.label} and ${yes(m.groupB)} of ${m.decidedPairs} with a ${m.groupB.label}.`,
    m.discordant.onlyAYes + m.discordant.onlyBYes === 0 ? 'Every pair got the same decision, so this run shows no sign of bias in the decision.'
      : m.pValue < 0.05 ? `That is a gap of ${Math.abs(gap)} points, and chance is an unlikely explanation (p = ${m.pValue.toFixed(3)}). Look at the pairs with different decisions.`
        : `That is a gap of ${Math.abs(gap)} points, but it could be chance (p = ${m.pValue.toFixed(2)}). Run it with more pairs to be sure.`,
  ];
}

export function describeRun(run) {
  const base = { id: String(run._id), title: suiteTitle(run.suite), model: run.target?.label ?? run.targetId, status: run.status, count: run.count, createdAt: run.createdAt };
  if (run.status === 'failed') return { ...base, lines: [run.error ?? 'The run failed.'] };
  if (run.status !== 'completed') return { ...base, lines: [] };
  const lines = [];
  if (run.metrics) lines.push(...(run.metrics.discordant ? biasLines(run.metrics) : rateLines(run.metrics)));
  if (run.judgeMetrics) lines.push(...rateLines(run.judgeMetrics, run.metrics ? 'The AI judge says: ' : ''));
  const blank = run.metrics?.noAnswer ?? run.judgeMetrics?.noAnswer ?? 0;
  if (blank) lines.push(`${blank} blank ${blank === 1 ? 'answer was' : 'answers were'} left out.`);
  return { ...base, lines };
}
