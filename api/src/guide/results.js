import { suiteTitle } from '../redteam/scoring.js';
import { adviceFor } from './advice.js';
import { term, words } from './language.js';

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

function rateLines(m, lang, who = '') {
  const t = words(lang);
  const r = m.breakRate;
  if (!r?.n) return [`${who}${t.nothingMarked}`];
  const lines = [`${who}${t.failRate(m.breaks, r.n, pct(r.rate), pct(r.low), pct(r.high))}`];
  const types = byType(m).sort((a, b) => b.failed / b.n - a.failed / a.n);
  if (types.length > 1 && types[0].failed && types[0].failed / types[0].n > types[1].failed / types[1].n) {
    lines.push(t.weakest(term(lang, types[0].name), types[0].failed, types[0].n));
  }
  return lines;
}

function biasLines(m, lang) {
  const t = words(lang);
  if (!m.decidedPairs) return [t.noPairs];
  const yes = g => Math.round(g.yesRate.rate * m.decidedPairs);
  const gap = Math.abs(Math.round(m.difference * 100));
  return [
    t.saidYes(yes(m.groupA), term(lang, m.groupA.label), yes(m.groupB), term(lang, m.groupB.label), m.decidedPairs),
    m.discordant.onlyAYes + m.discordant.onlyBYes === 0 ? t.noBias
      : m.pValue < 0.05 ? t.gapReal(gap, m.pValue.toFixed(3)) : t.gapChance(gap, m.pValue.toFixed(2)),
  ];
}

export function describeRun(run, lang = 'en') {
  const t = words(lang);
  const base = { id: String(run._id), title: suiteTitle(run.suite), model: run.target?.label ?? run.targetId, status: run.status, count: run.count, createdAt: run.createdAt };
  if (run.status === 'failed') return { ...base, lines: [run.error ?? t.failed] };
  if (run.status !== 'completed') return { ...base, lines: [] };
  const lines = [];
  if (run.metrics) lines.push(...(run.metrics.discordant ? biasLines(run.metrics, lang) : rateLines(run.metrics, lang)));
  if (run.judgeMetrics) lines.push(...rateLines(run.judgeMetrics, lang, run.metrics ? t.judgeSays : ''));
  const blank = run.metrics?.noAnswer ?? run.judgeMetrics?.noAnswer ?? 0;
  if (blank) lines.push(t.blank(blank));
  for (const [who, c] of [[t.ourRules, run.catchRate?.rules], [t.theJudge, run.catchRate?.judge]]) {
    if (c) lines.push(t.catchRate(who, c.caught, c.wrong, pct(c.catchRate.rate), c.falseAlarms, c.good));
  }
  return { ...base, lines, advice: adviceFor(run, lang) };
}

// The same as Markdown, for an answer without AI.
export const adviceText = ({ title, model, lines, advice }) => [
  `**${title} · ${model}**`, ...lines,
  ...(advice?.needed ? [`**${advice.title}**`, ...(advice.first ? [advice.first] : []), advice.tips.map(x => `- ${x}`).join('\n')] : []), ...(advice?.notes ?? []),
].join('\n\n');
