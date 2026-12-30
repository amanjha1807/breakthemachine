import { staticScan, summarizeFindings, merge } from '../audit.js';
import { runAgent, riskScore } from '../agent/agent.js';
import { config } from '../../config.js';

// A project audit: every file is scanned; the AI agent then investigates the
// riskiest files in depth. Findings carry the file they belong to.

const fileRisk = findings => riskScore(findings);

export async function scanProject(files) {
  const perFile = [];
  for (const f of files) {
    const r = await staticScan(f.code, f.language);
    perFile.push({ file: f, ...r, findings: r.findings.map(x => ({ ...x, file: f.path })) });
  }
  return perFile;
}

function stats(files, findings) {
  return files.map(f => {
    const mine = findings.filter(x => x.file === f.path);
    return { path: f.path, language: f.language, lines: f.code.split('\n').length, summary: summarizeFindings(mine), risk: fileRisk(mine) };
  });
}

export async function auditProject(files, { mode = 'static', replyLang = 'en', onStep = async () => {} } = {}) {
  const started = Date.now();
  const perFile = await scanProject(files);
  let findings = perFile.flatMap(p => p.findings);
  const scanners = { rules: true, eslint: perFile.some(p => p.scanners.eslint), agent: mode === 'agent' };
  const parseErrors = perFile.filter(p => p.parseError).map(p => ({ file: p.file.path, error: p.parseError }));
  const result = { scanners, parseErrors, patchedFiles: [], patchDiff: null, agent: null };

  if (mode === 'agent') {
    // Riskiest files first; files with no scanner signal can still hide logic bugs,
    // so the largest of those fill any remaining slots.
    const ranked = [...perFile].sort((a, b) => fileRisk(b.findings).score - fileRisk(a.findings).score || b.file.code.length - a.file.code.length);
    const targets = ranked.slice(0, config.AGENT_MAX_FILES);
    let n = 0;
    const agentRuns = [];
    for (const p of targets) {
      const path = p.file.path;
      await onStep({ n: ++n, tool: 'open', file: path, thought: `Investigating ${path} (${p.findings.length} scanner signal${p.findings.length === 1 ? '' : 's'}).`, result: `${p.file.code.split('\n').length} lines · ${p.file.language}`, ok: true, ms: 0 });
      const r = await runAgent(p.file.code, p.file.language, {
        replyLang,
        maxSteps: targets.length > 1 ? 10 : 14,
        onStep: s => onStep({ ...s, n: ++n, file: path }),
      });
      agentRuns.push({ path, r });
      findings = findings.filter(x => x.file !== path).concat(r.findings.map(x => ({ ...x, file: path })));
      if (r.patchedCode) result.patchedFiles.push({ path, code: r.patchedCode, original: p.file.code, patches: r.findings.filter(x => x.patch && ['verified', 'review'].includes(x.fixCheck?.status)).map(x => x.patch) });
    }
    const sum = k => agentRuns.reduce((s, a) => s + (a.r.agent[k] ?? 0), 0);
    result.agent = {
      version: agentRuns[0]?.r.agent.version, model: agentRuns[0]?.r.agent.model,
      summary: agentRuns.map(a => a.r.agent.summary && `${a.path}: ${a.r.agent.summary}`).filter(Boolean).join('\n'),
      filesInvestigated: agentRuns.map(a => a.path), reported: sum('reported'), rejected: sum('rejected'),
      durationMs: Date.now() - started,
      fixes: { proposed: agentRuns.reduce((s, a) => s + a.r.agent.fixes.proposed, 0), verified: agentRuns.reduce((s, a) => s + a.r.agent.fixes.verified, 0) },
    };
    result.patchDiff = result.patchedFiles.map(p => unifiedDiff(p.path, p.original, p.patches)).join('') || null;
    for (const p of result.patchedFiles) { delete p.original; delete p.patches; }
  }

  findings = merge(findings).sort((a, b) => ({ critical: 0, high: 1, medium: 2, low: 3 }[a.severity] - { critical: 0, high: 1, medium: 2, low: 3 }[b.severity]) || a.file.localeCompare(b.file) || a.line - b.line);
  // Risk after fixes: patched files re-scanned, other files unchanged.
  let after = null;
  if (result.patchedFiles.length) {
    const patchedPaths = new Set(result.patchedFiles.map(p => p.path));
    const rescanned = (await scanProject(result.patchedFiles.map(p => ({ path: p.path, code: p.code, language: files.find(f => f.path === p.path).language })))).flatMap(p => p.findings);
    const remaining = [...findings.filter(f => !patchedPaths.has(f.file)), ...rescanned];
    after = riskScore(remaining);
    result.patchedSummary = summarizeFindings(remaining);
  }
  return {
    ...result,
    findings,
    summary: summarizeFindings(findings),
    fileStats: stats(files, findings),
    risk: { before: riskScore(findings), after },
    durationMs: Date.now() - started,
  };
}

// Standard unified diff (3 lines of context) that `git apply` accepts.
export function unifiedDiff(path, original, patches) {
  const lines = original.replace(/\r\n?/g, '\n').split('\n');
  const sorted = [...patches].sort((a, b) => a.start - b.start).filter((p, i, a) => i === 0 || p.start > a[i - 1].end);
  if (!sorted.length) return '';
  const groups = [];
  for (const p of sorted) {
    const g = groups.at(-1);
    if (g && p.start - g.at(-1).end <= 7) g.push(p);
    else groups.push([p]);
  }
  let out = `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;
  let offset = 0;
  for (const g of groups) {
    const from = Math.max(1, g[0].start - 3);
    const to = Math.min(lines.length, g.at(-1).end + 3);
    const body = [];
    let oldCount = 0;
    let newCount = 0;
    for (let i = from; i <= to; ) {
      const p = g.find(x => x.start === i);
      if (p) {
        for (let j = p.start; j <= p.end; j++) { body.push(`-${lines[j - 1]}`); oldCount++; }
        for (const r of p.replacement.replace(/\r\n?/g, '\n').split('\n')) { body.push(`+${r}`); newCount++; }
        i = p.end + 1;
      } else {
        body.push(` ${lines[i - 1]}`);
        oldCount++;
        newCount++;
        i++;
      }
    }
    out += `@@ -${from},${oldCount} +${from + offset},${newCount} @@\n${body.join('\n')}\n`;
    offset += newCount - oldCount;
  }
  return out;
}
