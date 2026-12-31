import { SUITES } from './suites/index.js';
import { gradeAnswer } from './grading.js';
import { judgeAnswers } from './judge.js';
import { hasKnownAnswers, knownAnswers, knownSha } from './knownAnswers.js';
import { usesRules } from './scoring.js';
import { wilson } from '../stats.js';

// Break rate: how often the tested model fails. Catch rate: how many wrong answers the
// checker finds. Nobody knows the truth about new answers of a model, so the catch rate
// is measured on known answers to the same questions (knownAnswers.js), marked in the
// same way as the run: by our rules, by the judge, or by both.
export const hasCatchRate = run => hasKnownAnswers(run.suite);

// A judge costs requests, so it marks the known answers to the first questions only.
const JUDGE_QUESTIONS = 20;
export const judgeRequests = questions => Math.ceil((2 * Math.min(questions, JUDGE_QUESTIONS)) / 5);

// mark(row) is true (pass), false (fail) or null (unclear). An unclear mark on a wrong
// answer counts as missed, because the checker did not find it.
export function catchMetrics(rows, mark) {
  const wrong = rows.filter(r => r.truth === 'wrong');
  const good = rows.filter(r => r.truth === 'good');
  const failed = rs => rs.filter(r => mark(r) === false).length;
  const [caught, falseAlarms] = [failed(wrong), failed(good)];
  return { wrong: wrong.length, caught, good: good.length, falseAlarms, catchRate: wilson(caught, wrong.length), falseAlarmRate: wilson(falseAlarms, good.length) };
}

const ruleMark = suite => r => gradeAnswer(SUITES[suite], r, r.response).pass;
const judgeMark = r => (typeof r.judge?.pass === 'boolean' ? r.judge.pass : null);

export function rulesCatch(run) {
  const rows = knownAnswers(run.suite, run.results, run.seed);
  return { rules: catchMetrics(rows, ruleMark(run.suite)), judge: null, sha256: knownSha(rows) };
}

// The known answers that a judge marks. The two answers to one question go into
// different halves, each a mix of good and wrong ones, so the judge does not see them
// side by side. It is never told which are which.
export function rowsForJudge(run) {
  const rows = knownAnswers(run.suite, run.results, run.seed).slice(0, 2 * JUDGE_QUESTIONS);
  const half = side => rows.filter((_, i) => (Math.floor(i / 2) + i) % 2 === side);
  return [...half(0), ...half(1)];
}

// Everything a finished run stores about its catch rate. `earlier`: marks that the same
// judge gave to the same known answers in another run, so they are not paid for twice.
export async function measureCatch(run, { ask = null, earlier = null } = {}) {
  const out = { ...rulesCatch(run), error: null };
  if (!usesRules(run)) out.rules = null;
  if (!ask) return { catchRate: out, known: [] };
  try {
    const marked = earlier ?? (await judgeAnswers(run.suite, rowsForJudge(run), ask, run.replyLang)).results;
    const known = marked.map(({ caseId, judge }) => ({ caseId, judge }));
    out.judge = catchMetrics(joinMarks(run, known), judgeMark);
    return { catchRate: out, known };
  } catch (err) {
    // The result of the test itself is complete. Only this extra number is missing.
    out.error = err.userMessage ?? 'A temporary error occurred.';
    return { catchRate: out, known: [] };
  }
}

// The known answers of a run with the judge's marks. The answers and their truth always
// come from our own copy, never from what is stored or uploaded.
function joinMarks(run, known) {
  const marks = new Map(known.map(k => [k?.caseId, k?.judge]));
  return knownAnswers(run.suite, run.results, run.seed).filter(r => marks.has(r.caseId)).map(r => ({ ...r, judge: marks.get(r.caseId) }));
}

// Runs from before this feature get the number for our rules, which costs nothing.
export function catchOf(run) {
  if (run.catchRate) return run.catchRate;
  const current = run.status === 'completed' && hasCatchRate(run) && usesRules(run) && run.suiteVersion === SUITES[run.suite].version;
  return current ? { ...rulesCatch(run), error: null } : null;
}

// The known answers that the checker got wrong, for the result page.
export function catchMistakes(run) {
  const c = catchOf(run);
  if (!c) return [];
  const marks = new Map((run.known ?? []).map(k => [k.caseId, k.judge]));
  const rows = knownAnswers(run.suite, run.results, run.seed);
  if (knownSha(rows) !== c.sha256) return [];
  const byRules = ruleMark(run.suite);
  const slip = (r, pass) => (r.truth === 'wrong' ? pass !== false : pass === false);
  return rows.flatMap(r => {
    const judge = marks.get(r.caseId);
    const by = [...(c.rules && slip(r, byRules(r)) ? ['rules'] : []), ...(judge && slip(r, judgeMark({ judge })) ? ['judge'] : [])];
    return by.length ? [{ caseId: r.caseId, truth: r.truth, prompt: r.prompt, response: r.response, why: r.why, by, judgeReason: judge?.reason ?? null }] : [];
  });
}

// Checks the catch rate in a replay file. `run.results` holds the questions as they were
// built again from the seed. Our rules mark every known answer again. A judge's marks
// are its opinion, so they are only counted again.
export function verifyCatch(run) {
  const stored = run.catchRate;
  const again = rulesCatch(run);
  const rules = usesRules(run) ? again.rules : null;
  const known = Array.isArray(run.known) ? run.known : [];
  const ids = known.map(k => k?.caseId);
  const complete = JSON.stringify(ids) === JSON.stringify(rowsForJudge(run).map(r => r.caseId));
  const judge = known.length && complete ? catchMetrics(joinMarks(run, known), judgeMark) : null;
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return { ok: stored.sha256 === again.sha256 && same(stored.rules, rules) && same(stored.judge, judge) && (!known.length || complete), rules, judge };
}
