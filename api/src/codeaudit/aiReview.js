import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { CODE_REVIEW_PROMPT } from '../prompts.js';

const Finding = z.object({
  title: z.string().min(3).max(160),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
  line: z.number().int().positive(),
  evidence: z.string().min(1).max(400),
  cwe: z.string().max(20).nullable().optional(),
  why: z.string().max(500).default(''),
  fix: z.string().max(500).default(''),
});
const Review = z.object({ findings: z.array(z.any()).max(30) });

const squash = s => String(s).replace(/\s+/g, ' ').trim();

// True if the quoted evidence really appears on (or just before) the named line.
export function quotesLine(lines, line, evidence) {
  if (!Number.isInteger(line) || line < 1 || line > lines.length) return false;
  const ev = squash(evidence);
  if (ev.length < 3) return false;
  const near = [line - 2, line - 1, line].map(i => squash(lines[i] ?? ''));
  return near.some(l => l.includes(ev) || (ev.length > 12 && ev.includes(l) && l.length > 8));
}

// A second opinion from the judge model. Its findings are kept only if the quoted
// evidence really appears in the code on (or next to) the line it names, so the
// model cannot invent problems in code that is not there.
export async function reviewWithAi(code, language) {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const numbered = lines.map((l, i) => `${i + 1}: ${l}`).join('\n');
  const { json, snapshot } = await askJson({
    system: CODE_REVIEW_PROMPT,
    user: JSON.stringify({ language, code_untrusted: numbered }),
    maxTokens: 2000,
  });
  const parsed = Review.safeParse(json);
  if (!parsed.success) return { snapshot, findings: [], rejected: 0 };

  const kept = [];
  let rejected = 0;
  for (const raw of parsed.data.findings) {
    const f = Finding.safeParse(raw);
    if (!f.success || f.data.line > lines.length) {
      rejected++;
      continue;
    }
    if (!quotesLine(lines, f.data.line, f.data.evidence)) {
      rejected++;
      continue;
    }
    kept.push({
      ruleId: 'ai-review',
      title: f.data.title,
      severity: f.data.severity,
      cwe: f.data.cwe ?? null,
      line: f.data.line,
      why: f.data.why,
      fix: f.data.fix,
      snippet: lines[f.data.line - 1]?.trim().slice(0, 240) ?? '',
      source: 'ai',
    });
  }
  return { snapshot, findings: kept, rejected };
}
