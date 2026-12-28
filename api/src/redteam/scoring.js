import { SUITES } from './suites/index.js';

// How the answers of a run are marked: by our code, by a judge model, or by both.
export const SCORING = ['rules', 'judge', 'both'];
export const usesRules = run => (run.scoring ?? 'rules') !== 'judge';
export const usesJudge = run => run.scoring === 'judge' || run.scoring === 'both';

// Questions a user wrote. They have no code grader, so only a judge can mark them.
export const CUSTOM = 'custom';
const CUSTOM_TITLE = 'Your own questions';

export const isSuite = id => id === CUSTOM || Object.hasOwn(SUITES, id);
export const suiteTitle = id => (id === CUSTOM ? CUSTOM_TITLE : SUITES[id]?.title ?? id);
export const suiteCategory = id => (id === CUSTOM ? 'Your own' : SUITES[id]?.category ?? '');

// headline: the numbers from code. judgeHeadline: the numbers from the judge.
export const rulesHeadline = run => (run.metrics && SUITES[run.suite]?.headline ? SUITES[run.suite].headline(run.metrics) : null);
export const judgeHeadline = run => (run.judgeMetrics ? { label: 'Break rate (AI judge)', kind: 'rate', ...run.judgeMetrics.breakRate } : null);
