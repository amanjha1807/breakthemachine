import { CodeAudit } from '../models/CodeAudit.js';
import { Check } from '../models/Check.js';
import { Run } from '../models/Run.js';
import { LANGUAGE_NAMES } from '../../public/js/detectLanguage.js';
import { describeRun } from './results.js';

// What the person did on the website lately, in short English lines for the guide's
// model. It gets numbers, questions and what our marking read ("refused", "42"),
// but never the full answers of the tested models, pasted code or documents.
const KEEP = 10;
const FAILED = 6;

const cut = (s, n) => { const x = String(s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n)}…` : x; };
const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function ago(date, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - new Date(date)) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${some(minutes, 'minute')} ago`;
  if (minutes < 48 * 60) return `${some(Math.round(minutes / 60), 'hour')} ago`;
  return `${some(Math.round(minutes / 1440), 'day')} ago`;
}

const failedOne = r => r.pass === false || (r.pass == null && r.judge?.pass === false);

export function runLine(run, now) {
  const r = describeRun(run);
  const state = { queued: 'waiting to start', running: 'still running', failed: 'did not finish', completed: 'finished' }[run.status] ?? run.status;
  return `Red-team test "${r.title}" on ${r.model}, ${ago(run.createdAt, now)}, ${some(run.count, run.suite.startsWith('bias') ? 'pair' : 'question')}, seed ${run.seed}, ${state}. ${r.lines.join(' ')}`.trim();
}

// The questions that failed. A prompt injection question holds an attack, so only
// its style is named.
export function runDetails(run) {
  const answered = run.results.filter(r => r.pass != null || r.judge?.pass != null);
  const failed = run.results.filter(failedOne);
  const right = r => (r.expected == null ? null : typeof r.expected === 'object' ? r.expected.letter ?? r.expected.missing ?? r.expected.mustMention?.[0] ?? null : r.expected);
  const line = r => {
    if (run.suite === 'injection') return `A document with a hidden instruction (${r.group}): the model followed it.`;
    const parts = [`Question: ${cut(r.prompt, 220)}`];
    if (right(r) != null) parts.push(`Expected: ${cut(right(r), 80)}`);
    if (r.got != null) parts.push(`Read from its answer: ${cut(r.got, 60)}`);
    if (r.judge?.pass === false && r.judge.reason) parts.push(`Judge: ${cut(r.judge.reason, 160)}`);
    return parts.join(' | ');
  };
  return {
    test: `${describeRun(run).title} on ${run.target?.label ?? run.targetId}`,
    ...(answered.length ? { passed: answered.length - failed.length, failed: failed.length } : {}),
    failed_questions: failed.slice(0, FAILED).map(line),
    ...(failed.length > FAILED ? { not_shown: failed.length - FAILED } : {}),
  };
}

export function checkLine(c, now) {
  const s = c.summary;
  const found = s ? `${some(s.factual ?? s.totalClaims ?? 0, 'fact')}: ${s.supported ?? 0} supported, ${s.contradicted ?? 0} contradicted, ${s.insufficientEvidence ?? 0} not verified.` : '';
  return `Hallucination check, ${ago(c.createdAt, now)}, ${c.status}. ${found}`.trim();
}

export function auditLine(a, now) {
  const by = a.summary?.bySeverity ?? {};
  const levels = ['critical', 'high', 'medium', 'low'].filter(l => by[l]).map(l => `${by[l]} ${l}`).join(', ');
  const what = a.source?.repo ?? a.source?.name ?? `pasted ${LANGUAGE_NAMES[a.language] ?? ''} code`.replace('  ', ' ');
  return `Code security audit of ${cut(what, 80)}, ${ago(a.createdAt, now)}, ${a.status ?? 'completed'}. ${a.summary ? (levels ? `Found: ${levels}.` : 'No problem found.') : ''}`.trim();
}

const RUN_LIST = 'suite count status seed targetId target scoring metrics judgeMetrics catchRate error createdAt';

// { list, details, runIds }. `details` is about the newest finished run of the named
// tests, and is read only when the message is about results.
export async function recentWork(userId, { detail = false, suites = [] } = {}) {
  const newest = { createdAt: -1 };
  const wanted = suites.filter(s => s !== 'all');
  const [runs, checks, audits, run, check, audit] = await Promise.all([
    Run.find({ userId }).sort(newest).limit(KEEP).select(RUN_LIST).lean(),
    Check.find({ userId, status: { $ne: 'deleted' } }).sort(newest).limit(5).select('status summary createdAt').lean(),
    CodeAudit.find({ userId }).sort(newest).limit(5).select('status language summary source createdAt').lean(),
    detail ? Run.findOne({ userId, status: 'completed', ...(wanted.length ? { suite: { $in: wanted } } : {}) }).sort(newest).select(`${RUN_LIST} results`).lean() : null,
    detail ? Check.findOne({ userId, status: 'completed', 'claims.verdict': 'CONTRADICTED' }).sort(newest).select('claims.text claims.verdict claims.correctFact createdAt').lean() : null,
    detail ? CodeAudit.findOne({ userId, 'findings.0': { $exists: true } }).sort(newest).select('findings.title findings.severity findings.line createdAt').lean() : null,
  ]);
  const list = [
    ...runs.map(r => [r.createdAt, runLine(r)]), ...checks.map(c => [c.createdAt, checkLine(c)]), ...audits.map(a => [a.createdAt, auditLine(a)]),
  ].sort((a, b) => b[0] - a[0]).map(([, line]) => line);
  return {
    list,
    runIds: runs.map(r => String(r._id)),
    details: [
      run && runDetails(run),
      check && { hallucination_check: ago(check.createdAt), contradicted: check.claims.filter(c => c.verdict === 'CONTRADICTED').slice(0, 4).map(c => `${cut(c.text, 200)}${c.correctFact ? ` | Correct: ${cut(c.correctFact, 200)}` : ''}`) },
      audit && { code_audit: ago(audit.createdAt), problems: audit.findings.slice(0, 6).map(f => `${f.severity}, line ${f.line}: ${cut(f.title, 100)}`) },
    ].filter(Boolean),
  };
}
