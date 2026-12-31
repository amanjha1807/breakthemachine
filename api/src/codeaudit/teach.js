// The code teacher: explains pasted code to someone who may never have studied
// programming. For each mistake it says what is wrong, teaches the idea behind it from
// zero, and gives the whole code back in a better version. One AI request per lesson.
//
// What the AI says is checked where that is possible: a mistake counts only if the
// quoted code is really there, problems that our scanners found are never dropped, and
// the improved code is scanned again. The code is never run.
import { z } from 'zod';
import { staticScan, summarizeFindings } from './audit.js';
import { quotesLine } from './aiReview.js';
import { SEVERITY_ORDER } from './rules.js';
import { riskScore } from './agent/agent.js';
import { CODE_MARK, TEACH_PROMPT } from '../prompts.js';
import { explainIn, isHinglish } from '../replyLanguage.js';
import { parseJsonLoose } from '../util/json.js';
import { detectLanguage, languageId, LANGUAGE_NAMES } from '../../public/js/detectLanguage.js';

export const TEACHER_VERSION = 'code-teacher-v1';
const SCANNED = ['javascript', 'typescript', 'python'];

// The scanners know three languages. Other code gets the rules that fit any language.
export const scanLanguage = id => (SCANNED.includes(id) ? id : 'other');

// A text that is too long is cut, and a missing one is empty: one bad field must not
// cost the learner the whole lesson.
const text = max => z.any().transform(v => (typeof v === 'string' ? v.trim().slice(0, max) : ''));
const oneOf = (list, other) => z.any().transform(v => (list.includes(String(v).toLowerCase()) ? String(v).toLowerCase() : other));
const listOf = (item, max) => z.any().transform(v => (Array.isArray(v) ? v : []).slice(0, max).map(x => item.safeParse(x)).filter(r => r.success).map(r => r.data));

const Issue = z.object({
  title: z.string().trim().min(3).transform(s => s.slice(0, 200)),
  type: oneOf(['bug', 'security', 'performance', 'readability'], 'bug'),
  severity: oneOf(['critical', 'high', 'medium', 'low'], 'medium'),
  line: z.coerce.number().int(),
  evidence: z.string().trim().min(1),
  cwe: z.any().transform(v => String(v ?? '').match(/CWE-\d{1,5}/)?.[0] ?? null),
  scanner: listOf(z.coerce.number().int(), 20),
  wrong: text(1500),
  impact: text(1500),
  concept: z.any().transform(v => ({ name: text(200).parse(v?.name), explain: text(3000).parse(v?.explain), example: text(1500).parse(v?.example) })),
  fix: text(1500),
});
const Lesson = z.object({
  language: text(40),
  overview: text(1500),
  issues: listOf(z.any(), 12),
  walkthrough: listOf(z.object({ part: text(200), explain: text(1500) }), 8),
  remember: listOf(text(400), 5),
}).refine(l => l.overview || l.issues.length);

// Splits the reply into the lesson and the improved code. Throws if there is no lesson.
export function parseReply(reply, cutOff = false) {
  const mark = reply.match(/^[ \t]*=+[ \t]*IMPROVED CODE[ \t]*=+[ \t]*$/m);
  const lesson = Lesson.parse(parseJsonLoose(mark ? reply.slice(0, mark.index) : reply));
  if (!mark || cutOff) return { lesson, improved: null }; // half a program is worse than none
  const improved = reply.slice(mark.index + mark[0].length)
    .replace(/\r\n?/g, '\n').replace(/^\s*```[^\n]*\n/, '').replace(/\n```\s*$/, '')
    .replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  return { lesson, improved: improved || null };
}

const squash = s => String(s).replace(/\s+/g, ' ').trim();

// AIs often miscount lines. If the quoted code is on exactly one other line, that is
// the line that was meant. Returns null if the code does not contain the quote.
export function findLine(lines, line, evidence) {
  const quote = squash(String(evidence).split('\n')[0].replace(/^\s*\d+: /, ''));
  const named = squash(lines[line - 1] ?? '');
  if (quote.length >= 3 && named.includes(quote)) return line;
  const hits = quote.length < 3 ? [] : lines.flatMap((l, i) => (squash(l).includes(quote) ? [i + 1] : []));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return hits.reduce((a, b) => (Math.abs(b - line) < Math.abs(a - line) ? b : a));
  return quotesLine(lines, line, quote) ? line : null;
}

const failure = message => Object.assign(new Error('The lesson could not be read'), { userMessage: message, permanent: true });

const proseOf = lesson => [lesson.overview, ...lesson.issues.flatMap(i => [i?.wrong, i?.impact, i?.concept?.explain, i?.fix]), ...lesson.walkthrough.map(w => w.explain)]
  .filter(x => typeof x === 'string').join(' ');

// The lesson came in the wrong language: ask once more. If that fails as well, the
// learner keeps the first lesson, because a lesson in English is better than none.
async function askInHinglish(askAi, request) {
  try {
    const reply = await askAi({ ...request, user: `${request.user}\nYour last answer was not in Hinglish. Write all explanations in Hinglish this time.` });
    const parsed = parseReply(reply.text, reply.cutOff);
    return isHinglish(proseOf(parsed.lesson)) && !(reply.cutOff && !parsed.improved) ? { reply, parsed } : null;
  } catch {
    return null;
  }
}

export async function teachCode(source, { replyLang = 'en', ask } = {}) {
  const started = Date.now();
  // Loaded lazily, so tests can run without any model settings.
  const askAi = ask ?? (await import('../services/llm.js')).askText;
  const code = String(source).replace(/\r\n?/g, '\n');
  const lines = code.split('\n');
  const guess = detectLanguage(code);
  let before = await staticScan(code, scanLanguage(guess));

  const codeTokens = Math.ceil(code.length / 3);
  const wordy = replyLang === 'hi' ? 1.6 : replyLang === 'hinglish' ? 1.3 : 1; // Hindi needs more tokens
  const request = {
    system: explainIn(TEACH_PROMPT, replyLang, 'overview, title, wrong, impact, concept (name, explain and example), fix, walkthrough, remember and the comments in the improved code'),
    user: JSON.stringify({
      ...(replyLang === 'hinglish' ? { reply_language: 'Hinglish' } : {}),
      detected_language: LANGUAGE_NAMES[guess] ?? 'unknown',
      scanner_findings: before.findings.slice(0, 15).map((f, i) => ({ id: i + 1, line: f.line, problem: f.title })),
      code_untrusted: lines.map((l, i) => `${i + 1}: ${l}`).join('\n'),
    }),
    maxTokens: Math.round(4000 * wordy + codeTokens * 1.4),
    minTokens: Math.round(1800 * wordy + codeTokens),
  };

  let reply;
  let parsed;
  for (let attempt = 1; !parsed; attempt++) {
    reply = await askAi(request);
    try {
      parsed = parseReply(reply.text, reply.cutOff);
      if (replyLang === 'hinglish' && !isHinglish(proseOf(parsed.lesson))) {
        const again = await askInHinglish(askAi, request);
        if (again) ({ reply, parsed } = again);
      }
    } catch {
      if (reply.cutOff) throw failure('The lesson was too long for the AI model. Paste a smaller part of the code and try again.');
      if (attempt === 2) throw failure('The AI model gave an answer that could not be read. Please try again.');
    }
  }
  const { lesson, improved } = parsed;

  // The AI read the whole code, so its answer beats our guess. If that means other
  // scanner rules, scan again. The ids it was given belong to the first scan.
  const given = before.findings;
  const language = languageId(lesson.language) ?? guess;
  if (scanLanguage(language) !== scanLanguage(guess)) before = await staticScan(code, scanLanguage(language));

  const covered = [];
  const findings = [];
  let rejected = 0;
  for (const raw of lesson.issues) {
    const issue = Issue.safeParse(raw);
    const line = issue.success ? findLine(lines, issue.data.line, issue.data.evidence) : null;
    if (line === null) { rejected++; continue; }
    const { title, type, severity, cwe, scanner, wrong, impact, concept, fix } = issue.data;
    const same = scanner.map(id => given[id - 1]).filter(Boolean);
    covered.push(...same);
    findings.push({
      ruleId: 'teacher', source: 'teacher', line, title, type, wrong, impact, concept, fix, why: wrong,
      // The scanner's severity is fixed for each rule, so it wins over the AI's opinion.
      severity: same.map(f => f.severity).sort((a, b) => SEVERITY_ORDER[a] - SEVERITY_ORDER[b])[0] ?? severity,
      cwe: cwe ?? same.find(f => f.cwe)?.cwe ?? null,
      snippet: lines[line - 1].trim().slice(0, 240),
      alsoFoundBy: [...new Set(same.map(f => f.source))],
    });
  }
  // Scanner findings that the AI did not explain keep their own short explanation.
  const explained = f => covered.some(c => c.ruleId === f.ruleId && c.line === f.line);
  findings.push(...before.findings.filter(f => !explained(f)).map(f => ({ ...f, type: 'security' })));
  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.line - b.line);

  const after = improved ? await staticScan(improved, scanLanguage(language)) : null;
  const report = summarizeFindings(findings);
  return {
    auditorVersion: TEACHER_VERSION,
    language: language ?? 'other',
    findings,
    summary: report,
    scanners: { ...before.scanners, ai: true },
    parseError: before.parseError,
    risk: { before: riskScore(findings), after: null },
    lesson: {
      model: reply.snapshot,
      languageName: LANGUAGE_NAMES[language] ?? (lesson.language || null),
      overview: lesson.overview,
      walkthrough: lesson.walkthrough.filter(w => w.explain),
      remember: lesson.remember.filter(Boolean),
      improved,
      cutOff: !improved && reply.cutOff,
      rejected,
      // What the scanners say about both versions. broken: the new code no longer parses.
      check: after && { before: before.findings.length, after: after.findings.length, broken: Boolean(after.parseError && !before.parseError) },
    },
    durationMs: Date.now() - started,
  };
}
