import { scanWithRules, SEVERITY_ORDER } from './rules.js';
import { scanWithEslint } from './eslint.js';

export const AUDITOR_VERSION = 'code-audit-v1';

// Several scanners can report the same problem. Keep one finding per line and
// weakness, preferring rule and ESLint findings (reproducible) over AI ones.
export function merge(findings) {
  const rank = { rules: 0, eslint: 1, ai: 2, agent: 2 };
  const out = [];
  for (const f of [...findings].sort((a, b) => rank[a.source] - rank[b.source])) {
    const dup = out.find(o => o.line === f.line && (o.cwe && o.cwe === f.cwe || o.ruleId === f.ruleId));
    if (dup) {
      dup.alsoFoundBy = [...new Set([...(dup.alsoFoundBy ?? []), f.source])].filter(s => s !== dup.source);
      // The agent adds what scanners cannot: an exploit scenario and a verified patch.
      for (const k of ['exploit', 'patch', 'fixCheck', 'agentNote']) if (f[k] && !dup[k]) dup[k] = f[k];
      continue;
    }
    out.push({ ...f });
  }
  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.line - b.line);
}

export function summarizeFindings(findings) {
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) bySeverity[f.severity]++;
  return { total: findings.length, bySeverity, blocking: bySeverity.critical + bySeverity.high };
}

// Deterministic part only (rules + ESLint). Used by the benchmark too.
export async function staticScan(code, language) {
  const eslint = await scanWithEslint(code, language);
  return {
    findings: merge([...scanWithRules(code, language), ...eslint.findings]),
    scanners: { rules: true, eslint: eslint.ran },
    parseError: eslint.parseError ?? null,
  };
}

export async function auditCode(code, language, { aiReview = false } = {}) {
  const base = await staticScan(code, language);
  let ai = null;
  let aiError = null;
  if (aiReview) {
    try {
      // Loaded lazily, so the static scanner and benchmark run without any model config.
      const { reviewWithAi } = await import('./aiReview.js');
      ai = await reviewWithAi(code, language);
    } catch (err) {
      aiError = err.status === 503 ? err.message : 'The AI review failed. Static results are shown.';
    }
  }
  const findings = ai ? merge([...base.findings, ...ai.findings]) : base.findings;
  return {
    auditorVersion: AUDITOR_VERSION,
    findings,
    summary: summarizeFindings(findings),
    scanners: { ...base.scanners, ai: Boolean(ai) },
    parseError: base.parseError,
    ai: ai ? { model: ai.snapshot, kept: ai.findings.length, rejected: ai.rejected } : null,
    aiError,
  };
}
