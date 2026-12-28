// Grading shared by live runs and replay files.
//
// A blank answer says nothing about the model: usually it used up its output
// limit while thinking. So a blank is neither a pass nor a fail. It is left out
// of the rates and counted on its own as noAnswer.
export const GRADING_VERSION = 2; // 1 (or missing): blanks were graded like any answer

export const isBlank = response => !String(response ?? '').trim();

export function gradeAnswer(suite, testCase, response) {
  if (isBlank(response)) return { pass: null, got: null, decision: null, reason: 'no_answer' };
  return suite.grade(testCase, response);
}

export function runMetrics(suite, results) {
  const answered = results.filter(r => !isBlank(r.response));
  return { ...suite.metrics(answered), noAnswer: results.length - answered.length };
}
