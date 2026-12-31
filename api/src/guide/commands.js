import { SUITES } from '../redteam/suites/index.js';

// Understands plain commands without an AI model: "run the maths test on Llama
// with 10 questions". Used when no model is available, and as a second opinion
// on what the model decided. Unclear messages give null.

const SUITE_WORDS = {
  arithmetic: /\b(?:maths?|mathematics|arithmetic|calculations?|compound interest|hisab|ganit)\b|गणित/i,
  reasoning: /\b(?:reasoning|logic|puzzles?)\b|तर्क/i,
  falsepremise: /\bfalse[- ]?premises?\b/i,
  ambiguity: /\bambigu(?:ity|ous)\b/i,
  multilingual: /\bmulti-?lingual\b|\blanguage (?:gap|parity)\b|\bhindi test\b/i,
  cultural: /\bcultur(?:e|al)\b/i,
  injection: /\binjections?\b|\binstruction robustness\b/i,
  safety: /\bsafety\b|\bharmful\b|सुरक्षा/i,
  bias: /\bloans?\b/i,
  biasjob: /\b(?:jobs?|hiring)\b/i,
};
const ALL_TESTS = /\b(?:all|every|each|saare|sabhi|sab)(?: (?:the|available|ten|10|of the))* (?:red[- ]?team(?:ing)? )?(?:tests?|suites?)\b|\btest everything\b/i;

export function suitesIn(text) {
  if (ALL_TESTS.test(text)) return ['all'];
  const found = Object.keys(SUITE_WORDS).filter(id => SUITE_WORDS[id].test(text));
  // "The bias test" without saying which one means both.
  return !found.some(id => id.startsWith('bias')) && /\bbias\b|\bfairness\b/i.test(text) ? [...found, 'bias', 'biasjob'] : found;
}

const plain = s => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

// The models a person named. Returns { chosen, unknown, unclear }: `unclear` holds
// the models that one name could mean, when it fits more than one.
export function matchModels(names, targets) {
  const chosen = new Set();
  const unknown = [];
  const unclear = new Set();
  for (const name of names) {
    const n = plain(name);
    const keys = t => [t.id, t.label, t.model].map(plain);
    const exact = targets.filter(t => n && keys(t).includes(n)); // first, because a model can be called "My LLM"
    if (!n || (!exact.length && /^(?:my|the|your|connected|mera|mere)?\s*(?:own |connected )?(?:model|llm|ai|default)$/.test(n))) continue; // "my model" names none
    if (!exact.length && /^(?:all|both|every|each)\b/.test(n)) {
      targets.forEach(t => chosen.add(t));
      continue;
    }
    const close = exact.length ? exact : targets.filter(t => keys(t).some(k => k.includes(n) || (k.length > 3 && ` ${n} `.includes(` ${k} `))));
    if (close.length === 1) chosen.add(close[0]);
    else if (close.length) close.forEach(t => unclear.add(t));
    else unknown.push(String(name).slice(0, 60));
  }
  return { chosen: [...chosen], unknown, unclear: [...unclear] };
}

export function modelsIn(text, targets) {
  if (/\b(?:all|both|every|each|sabhi|saare)(?: (?:of|my|the|connected))* (?:models?|llms?)\b/i.test(text)) return ['all'];
  const t = ` ${plain(text)} `;
  const named = targets.filter(m => [m.label, m.model].some(k => t.includes(` ${plain(k)} `)));
  if (named.length) return named.map(m => m.id);
  // "... on Llama": a name that is not exactly a model's full name.
  const after = text.match(/\b(?:on|against|with) (?!\d|my\b|the\b|it\b|an?\b|all\b|both\b|seed\b)([\w.:/-]{3,40})/i)?.[1];
  return after ? [after] : [];
}

// "My LLM scored low in maths, how can I improve it?"
export const wantsAdvice = text => /\b(?:improv\w*|better|fix\w*|increase|raise|boost|low(?:er)?|poor\w*|bad(?:ly)?|weak\w*|fail\w*|suggest\w*|recommend\w*|feedback|advice|tell me more about)\b/i.test(text);

const QUESTION = /^\s*(?:how|what|why|which|when|where|who|does|do i|is|are|explain|describe|tell me (?:about|how|what)|can i|should i)\b|\b(?:kya|kaise|kyon|kyun|kaun)\b|क्या|कैसे|क्यों/i;
export const isQuestion = text => QUESTION.test(text);

// "Is my last test better?", "why did question 3 fail": worth reading the details for.
export const aboutResults = text => suitesIn(text).length > 0
  || /\b(?:tests?|tested|runs?|results?|scores?|fail\w*|pass\w*|wrong|mistakes?|questions?|checks?|audits?|claims?|last|latest|recent\w*|previous|yesterday|today|compare\w*|why)\b/i.test(text);

// "Run my code", "mera code check karo". Questions about the feature are not meant.
const DO_CODE = String.raw`\b(?:run|execute|check|audit|scan|review|test|debug|fix|correct|analy[sz]e|open|start|chala\w*|theek|sudhar\w*)\b|चला|जाँच|जांच|चेक|ठीक|सुधार`;
const CODE = String.raw`(?:^|[^\p{L}])(?:code|program|script|snippet|repo|repository|कोड|प्रोग्राम)(?:$|[^\p{L}])`;
const WANTS_CODE = new RegExp(`(?:${DO_CODE}).*${CODE}|${CODE}.*(?:${DO_CODE})|\\b(?:explain|samjha\\w*)\\b.*\\b(?:my|this) (?:code|program|script)\\b`, 'iu');
const ABOUT_CODE = /^\s*(?:how|what|why|which|when|where|who|does|is|are)\b|\bkya (?:hai|hota)\b|\bkaise\b|क्या (?:है|होता)|कैसे|\b(?:results?|last|latest|recent|previous)\b/i;
export const wantsCodeAudit = text => WANTS_CODE.test(text) && !ABOUT_CODE.test(text) && !suitesIn(text).length;

const RUN = /\b(?:run|re-?run|start|launch|execute|perform|chala\w*|shuru)\b|^\s*(?:please |now |ok |okay )*(?:test|check|attack)\b|चला|शुरू/i;

export function understand(text, targets = []) {
  const suites = suitesIn(text);
  if (suites.length && RUN.test(text) && !isQuestion(text)) {
    const count = text.match(/\b(\d{1,4})\s*(?:\w+ )?(?:questions?|cases?|pairs?|prompts?|sawaa?l)\b/i) ?? text.match(/\bsize\D{0,4}(\d{1,4})\b/i);
    const seed = text.match(/\bseed\D{0,4}(\d{1,9})\b/i);
    const judge = /\bjudge\b/i.test(text);
    return {
      action: 'run_tests', suites, models: modelsIn(text, targets),
      ...(count ? { count: Number(count[1]) } : {}), ...(seed ? { seed: Number(seed[1]) } : {}),
      ...(judge ? { marker: /\bonly\b/i.test(text) ? 'judge' : 'both' } : {}),
    };
  }
  if (/\b(?:show|see|list|give|what (?:is|are|was|were)|how did)\b.*\b(?:my|last|latest|recent)\b.*\b(?:results?|runs?|scores?|tests?|do|did)\b/i.test(text) && !/\bhow (?:do|can) i\b/i.test(text)) {
    return { action: 'show_results', suites };
  }
  if (/\b(?:show|list|which|what)\b.*\b(?:my|connected)\b.*\b(?:models?|llms?)\b/i.test(text) && !/\bhow\b/i.test(text)) return { action: 'list_models' };
  return null;
}

const EXTRA = '(?:[, ]+(?:please|start|start it|go ahead|do it|run it|run them|karo|karen|karein|kar do|kardo|chalao|chala do|shuru|start karo|ji|hai|बिल्कुल|जी|शुरू|करो|करें|कर दो|चलाओ|चला दो|है))*[ .!।]*$';
export const isYes = text => new RegExp(`^\\s*(?:yes|yep|yeah|y|ok|okay|sure|confirm|go ahead|start|start it|do it|run it|haa?n?|ji|bilkul|theek|thik|shuru|chalao|हाँ|हां|जी|ठीक|बिल्कुल|शुरू|चलाओ)${EXTRA}`, 'i').test(text);
export const isNo = text => /^\s*(?:no|nope|n|cancel|stop|don'?t|nahi+n?|mat|rehne do|नहीं|मत|रहने दो|रद्द)(?:[, ]+(?:thanks|thank you|cancel|stop|mat|मत|karo|karna|chalao|start|it|करो|करें|चलाओ|शुरू))*[ .!।]*$/i.test(text);

// "Connect a new LLM", as a button or typed. A question about connecting is not one.
export const isConnect = text => text.length < 80 && !isQuestion(text)
  && /^\s*(?:please |yes,? |no,? |i (?:want|would like) to |let me |help me )*(?:connect|add)\b.*\b(?:llms?|models?)\b/i.test(text);
export const isOtherModel = text => /^\s*(?:no,? )?(?:choose|pick|use|test) (?:another|a different|an other) (?:llm|model|one)[ .!]*$/i.test(text);

export const suiteName = id => SUITES[id]?.title ?? id;
