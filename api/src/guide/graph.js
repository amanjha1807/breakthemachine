import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { SUITES } from '../redteam/suites/index.js';
import { canJudge } from '../redteam/judge.js';
import { judgeRequests } from '../redteam/catchRate.js';
import { aboutResults, isConnect, isNo, isOtherModel, isQuestion, isYes, matchModels, modelsIn, suiteName, suitesIn, understand, wantsAdvice, wantsCodeAudit } from './commands.js';
import { buildPrompt, readDecision, readRewrite, readTranslation, rewritePrompt, translatePrompt } from './prompt.js';
import { codeIn } from './codeInChat.js';
import { languageOf, ownWords, reply as button, words, wrongLanguage } from './language.js';

// The AI guide as a LangGraph workflow. One message goes through it once:
//
//   START ─► translate (finds the language; Hindi and Hinglish to English)
//          ┌─ (the person approves, or picks a model) ───────────► plan ─┬─► run ─► END
//          ├─ (wants to connect a model) ─► connect ─► END         ▲     └─► END (asks for approval)
//          ├─ (code to run or check) ─► code_audit ─► END
//          └─► search ─► decide ─┬─► answer ─► END                 │
//                                ├─► results ─► END                │
//                                ├─► models ─► END                 │
//                                ├─► code_audit ─► END             │
//                                └─► run_tests ────────────────────┘
//
// No test starts without the person's approval. A request always ends in a question
// ("Which LLM?" or "Shall I start?"), which is saved as `pending`. Only the person's
// reply to it can reach "run". The AI is used only to translate and in "decide", and
// approval is read from the person's own words, so the AI cannot approve.

export const DEFAULTS = { count: 10, seed: 42 };
const MAX_REQUESTS = 60; // more than this, or more runs than MAX_RUNS, is a big job
const MAX_RUNS = 3;

const TESTS = ['maths', 'reasoning', 'safety', 'injection'];
const buttons = (lang, ...ids) => ids.map(id => button(lang, id));

const last = () => Annotation({ reducer: (_, b) => b, default: () => null });
const State = Annotation.Root({
  // Given at the start.
  userId: last(),
  message: last(),
  lang: Annotation({ reducer: (_, b) => b, default: () => 'en' }), // language of the replies: first the one of the chat, then the one of the message
  history: last(), // earlier messages: [{ role, text }]
  picked: last(), // id of the model the person has just connected in the chat
  pending: last(), // the test that waits for approval: { request, need: 'model' or 'confirm', title, options, connect }
  targets: last(), // models that can be tested
  // Filled in on the way.
  own: last(), // the message, with a suggested reply turned into English
  english: last(), // the message in English
  pasted: last(), // code in the message: { code, prose }
  notes: last(),
  decision: last(),
  latest: last(), // the person's latest results, when they ask for advice
  problem: last(), // why the AI was not used
  plan: last(),
  reply: last(), // { text, sources, runs, options }
  steps: Annotation({ reducer: (a, b) => [...a, ...b], default: () => [] }),
});

const say = (text, more = {}) => ({ reply: { text, sources: [], runs: [], options: [], ...more } });
const source = ({ section: s }) => ({ id: s.id, page: s.page, title: s.heading, link: s.link });

const namesModel = (text, targets) => {
  const { chosen, unclear } = matchModels([text], targets);
  return chosen.length + unclear.length > 0;
};

// How many requests one run sends to the tested model.
const requestsFor = (suite, { seed, count }) => SUITES[suite].build({ seed, count }).cases.length;

// deps: { index, ask(prompt) or null, judges(), runsLeft(), start(jobs, targetIds), recentRuns(suites),
//         results(): the person's latest results, described: [{ id, suite, failed, text, say }],
//         recent({ detail, suites }): what they did lately, see recent.js }
// They come from routes/guide.js, and from the tests.
export function buildGuide(deps) {
  const howTo = () => ({ sources: [source({ section: deps.index.get('connect-your-llm-how-to-connect-a-model-step-by-step') })] });
  // A test that waits for approval keeps waiting while the person asks something else.
  const stillWaiting = (reply, p, lang) => {
    if (!p?.title) return reply;
    const t = words(lang);
    return { ...reply, text: `${reply.text}\n\n${t.waiting(p.title)} ${p.connect ? t.waitConnect : p.need === 'confirm' ? t.waitConfirm : t.waitModel}`, options: p.options, connect: p.connect };
  };

  // ---------- translate: everything after this works on English ----------
  async function translate({ message, lang: chatLang, history, pending, picked, targets }) {
    // Pasted code goes to the Code security audit as it is, without any AI.
    const pasted = picked ? null : codeIn(message);
    if (pasted) return { pasted, lang: languageOf(pasted.prose) ?? chatLang, own: message, english: `${pasted.prose} (pasted code)`.trim() };
    const own = ownWords(message) ?? message;
    // The person's language is the one they just wrote in. A model's name, "ok" or
    // a click goes on in the language of the question it answers.
    const reply = pending && (picked || isYes(message) || isNo(message) || namesModel(message, targets));
    const lang = (picked || (reply && languageOf(message) !== 'hi') ? pending?.lang : languageOf(message)) ?? chatLang;
    // Suggested replies, a yes or no, and names of models are understood as they are.
    const clear = lang === 'en' || own !== message || isYes(message) || isNo(message) || wantsCodeAudit(message) || (pending && matchModels([message], targets).chosen.length);
    if (clear || !deps.ask) return { lang, own, english: own };
    try {
      return { lang, own, english: readTranslation(await deps.ask(translatePrompt({ message, history: history ?? [], targets }))) ?? own };
    } catch (err) {
      return { lang, own, english: own, problem: err.userMessage ?? 'The AI model could not be reached.' }; // no second try in "decide"
    }
  }

  // ---------- search: find the parts of the knowledge base that fit ----------
  async function search({ english, history }) {
    const before = (history ?? []).filter(m => m.role === 'user').at(-1)?.text ?? '';
    return { notes: deps.index.search(english, { k: 5, context: before }), steps: ['Searched the knowledge base'] };
  }

  // ---------- decide: a question, or something to do? ----------
  async function decide({ own, english: message, lang, problem: down, history, notes, targets }) {
    const plain = understand(message, targets); // what simple rules make of it
    const [results, recent] = await Promise.all([
      wantsAdvice(message) && deps.results ? deps.results() : [],
      deps.ask && !down && deps.recent ? deps.recent({ detail: aboutResults(message), suites: suitesIn(message) }) : null,
    ]);
    let decision = null;
    let problem = down;
    if (deps.ask && !down) {
      try {
        decision = readDecision(await deps.ask(buildPrompt({ message, history: history ?? [], notes, targets, results: results.filter(r => !recent?.runIds.includes(r.id)).map(r => r.text), recent, lang })));
        if (!decision) problem = 'The AI model did not reply in the form it was asked for.';
      } catch (err) {
        problem = err.userMessage ?? 'The AI model could not be reached.';
      }
      // A model may slip into another language. Only then, a second request repairs it.
      if (decision?.action === 'answer' && wrongLanguage(decision.text, lang)) {
        const text = readRewrite(await deps.ask(rewritePrompt(decision.text, lang)).catch(() => ''));
        if (text && !wrongLanguage(text, lang)) decision = { ...decision, text };
      }
    } else problem ??= words(lang)[deps.noAi ?? 'noAiSetUp'];

    // A clear command is carried out even if the model only talked about it, and
    // a "how do I ..." question never starts a test.
    if (decision?.action === 'answer' && plain?.action === 'run_tests') decision = plain;
    else if (decision?.action === 'run_tests' && !plain && /^\s*(?:how|what|why)\b/i.test(message) && isQuestion(message)) decision = null;
    // Small models leave things out: fill the gaps with what the message says.
    else if (decision?.action === 'run_tests' && plain?.action === 'run_tests') {
      const valid = decision.suites.filter(id => id === 'all' || Object.hasOwn(SUITES, id));
      decision = { ...decision, suites: valid.length ? valid : plain.suites, models: decision.models.length ? decision.models : plain.models,
        count: decision.count ?? plain.count, seed: decision.seed ?? plain.seed, marker: decision.marker ?? plain.marker };
    }
    // A name that got lost in the translation.
    if (decision?.action === 'run_tests' && !decision.models.length && own !== message) decision = { ...decision, models: modelsIn(own, targets) };
    decision ??= plain ?? { action: 'answer', text: '', sources: [] };
    const what = { answer: 'answer a question', run_tests: 'run a test', show_results: 'show results', list_models: 'list models', open_code_audit: 'open the code audit' }[decision.action];
    return { decision, problem, latest: results, steps: [`Decided to ${what}${problem ? ' (without AI)' : ''}`] };
  }

  // ---------- answer ----------
  async function answer({ decision, english, notes, problem, latest, lang }) {
    if (decision.text) {
      const used = [...new Set(decision.sources)].map(n => notes[n - 1]).filter(Boolean);
      return { ...say(decision.text, { sources: used.map(source) }), steps: ['Answered from the knowledge base'] };
    }
    // Without AI: suggestions for the run they mean, or for their weakest one.
    const named = suitesIn(english);
    const weak = (latest ?? []).filter(r => r.failed && (!named.length || named.includes(r.suite))).sort((a, b) => b.failed - a.failed)[0];
    if (weak) return { ...say(`${weak.say(lang)}${problem ? `\n\n*${problem}*` : ''}`), steps: ['Read your latest results'] };
    // Or show the best section as it is, and offer the next ones.
    const good = notes.filter(n => n.match >= 0.5);
    const why = problem ? `\n\n${words(lang).fromNotes(problem)}` : '';
    if (!good.length) {
      return say(words(lang).notFound + (problem ? `\n\n*${problem}*` : ''), { options: buttons(lang, 'platform', 'choose', 'howConnect') });
    }
    const [best, ...others] = good;
    return {
      ...say(`**${best.section.heading}**\n\n${best.section.text}${why}`, { sources: [source(best)], options: others.slice(0, 3).map(n => n.section.heading) }),
      steps: ['Answered from the knowledge base'],
    };
  }

  // ---------- plan: turn the choice into runs, and get the person's approval ----------
  async function plan({ own, english, lang, pending, picked, decision, targets }) {
    const t = words(lang);
    let request = decision;
    let approved = false; // said yes to exactly this job
    let choseModel = false; // answered "Which LLM?", which is approval too, unless the job is big
    if (!decision) {
      if (!pending) return { ...say(t.connectedNoTest, { options: buttons(lang, ...TESTS) }), steps: ['Connected the model'] };
      request = pending.request;
      if (picked) {
        request = { ...request, models: [picked] };
        choseModel = true;
      } else if (isOtherModel(own) || isOtherModel(english)) request = { ...request, models: [], choose: true };
      else if (pending.need === 'confirm' && isYes(own)) approved = true;
      // A yes that only the translation shows is asked again, with buttons.
      else if (pending.need !== 'confirm' || !isYes(english)) {
        // The same for a model that only the translation names.
        choseModel = own === english || namesModel(own, targets);
        const said = choseModel ? own : english;
        const named = matchModels([said], targets).chosen.length ? [] : modelsIn(said, targets);
        request = { ...request, models: named.length ? named : [said] };
      }
    }
    const checked = async () => {
      const wanted = request.suites.includes('all') ? Object.keys(SUITES) : [...new Set(request.suites)].filter(id => Object.hasOwn(SUITES, id));
      if (!wanted.length) return say(t.whichTest, { options: buttons(lang, ...TESTS) });
      const left = await deps.runsLeft();
      if (!left) return say(t.noRunsLeft);

      const notes = [];
      const asked = request.count ?? DEFAULTS.count;
      const count = Math.min(60, Math.max(5, asked));
      if (count !== asked) notes.push(t.clamped(count));
      const seed = request.seed ?? DEFAULTS.seed;
      const title = wanted.length === Object.keys(SUITES).length ? t.allTests(wanted.length) : t.list(wanted.map(suiteName));
      const size = t.size(count, wanted.every(id => id.startsWith('bias')), wanted.length > 1);
      // Ends the message with a question. Only the person's reply can go on from here.
      const ask = (text, need, options, models, connect) => ({
        ...say(text, { options, connect }),
        pending: { request: { ...request, choose: undefined, suites: wanted, models }, need, title, options, connect, lang },
      });

      if (!targets.length) return ask(`${t.noLlm(title, size)}\n\n${t.keyNote}`, 'model', buttons(lang, 'cancel'), [], true);

      // Which model? The person decides, also when only one is connected.
      const { chosen, unknown, unclear } = matchModels(request.models ?? [], targets);
      const models = chosen.length ? chosen : targets.length === 1 && !request.choose ? targets : [];
      if (unknown.length || unclear.length || !models.length) {
        const from = unclear.length ? unclear : targets;
        const why = unknown.length ? `${t.unknown(t.list(unknown.map(u => `"${u}"`)))} ` : '';
        return ask(why + t.whichLlm(title, size), 'model',
          [...from.slice(0, 6).map(m => m.label), ...(from.length > 1 && !unclear.length ? buttons(lang, 'all') : []), ...buttons(lang, 'connect', 'cancel')], []);
      }

      // Who marks: a judge only where the test allows one.
      let judge = null;
      if (['judge', 'both'].includes(request.marker)) {
        const judges = await deps.judges();
        const independent = judges.filter(j => !models.some(m => m.model === j.model));
        judge = independent[0] ?? judges[0] ?? null;
        if (judge && !independent.length) notes.push(t.selfJudge(judge.label));
        if (!judge) notes.push(t.noJudge);
      }
      const jobs = wanted.map(suite => ({ suite, seed, count, scoring: judge && canJudge(suite) ? request.marker : 'rules', judgeId: judge && canJudge(suite) ? judge.id : undefined }));
      if (judge && jobs.some(j => j.scoring === 'rules')) notes.push(t.biasNoJudge);

      const sizes = jobs.map(j => ({ ...j, requests: requestsFor(j.suite, j) }));
      for (const j of sizes) if (j.requests < count) notes.push(t.onlyHas(suiteName(j.suite), j.requests));
      const requests = sizes.reduce((s, j) => s + j.requests + (j.judgeId ? Math.ceil(j.requests / 5) + judgeRequests(j.requests) : 0), 0) * models.length;
      const runs = jobs.length * models.length;
      if (runs > left) return say(t.tooManyRuns(runs, left));

      const what = t.on(title, t.list(models.map(m => m.label)));
      const big = requests > MAX_REQUESTS || runs > MAX_RUNS;
      if (!approved && (big || !choseModel)) {
        return ask([
          [big && t.bigJob, t.confirm(what, size, runs, requests), big && t.freePlan].filter(Boolean).join(' '),
          ...notes,
          t.shallI,
        ].join('\n\n'), 'confirm', buttons(lang, 'yes', ...(targets.length > 1 ? ['other'] : []), 'connect', 'cancel'), models.map(m => m.id));
      }
      return { plan: { jobs, targetIds: models.map(m => m.id), what, size, seed, requests, judge: jobs.some(j => j.judgeId) ? judge : null, marker: request.marker, notes } };
    };
    // Whatever waited before is settled now, unless this step asks again.
    const result = { pending: null, ...(await checked()) };
    return { ...result, steps: ['Checked the test, model, size and daily limit', result.plan ? 'You approved it' : result.pending ? 'Waiting for your approval' : 'Nothing to start'] };
  }

  // ---------- connect: the form for a new model, in the chat ----------
  async function connect({ pending, lang }) {
    const t = words(lang);
    const options = pending ? buttons(lang, 'cancel') : [];
    return {
      ...say(`${pending ? t.connectFor(pending.title) : t.connectOnly}\n\n${t.keyNote}`, { connect: true, options }),
      pending: pending && { ...pending, need: 'model', connect: true, options },
      steps: ['Opened the form to connect a model'],
    };
  }

  // ---------- run ----------
  async function run({ plan: p, lang }) {
    const t = words(lang);
    let ids;
    try {
      ids = await deps.start(p.jobs, p.targetIds);
    } catch (err) {
      if (!(err.status < 500)) throw err;
      return { ...say(t.couldNotStart(err.message)), steps: ['The run could not be started'] };
    }
    const by = !p.judge ? t.byRules : p.marker === 'both' ? t.byBoth(p.judge.label) : t.byJudge(p.judge.label);
    return {
      ...say([t.started(p.what, p.size, p.seed, by), ...p.notes].join('\n\n'), { runs: ids }),
      steps: [`Started ${ids.length} run${ids.length === 1 ? '' : 's'}`],
    };
  }

  // ---------- results and models ----------
  async function results({ decision, lang }) {
    const t = words(lang);
    const suites = (decision.suites ?? []).filter(id => Object.hasOwn(SUITES, id));
    const runs = await deps.recentRuns(suites);
    if (!runs.length) return say(suites.length ? t.noRunsOf(t.list(suites.map(suiteName))) : t.noRuns, { options: buttons(lang, ...TESTS) });
    return { ...say(t.latest(runs.length), { runs: runs.map(r => String(r._id)) }), steps: ['Read your latest runs'] };
  }

  async function models({ targets, lang }) {
    const t = words(lang);
    if (!targets.length) return say(t.noModels, { ...howTo(), options: buttons(lang, 'connect') });
    return say(t.models(targets.length, targets.map(m => `- **${m.label}** (${m.model})${m.mine ? '' : `, ${t.onServer}`}`).join('\n')), { options: buttons(lang, 'reasoning') });
  }

  // ---------- code: the guide runs no code, the Code security audit reads it ----------
  async function codeAudit({ pasted, lang }) {
    const t = words(lang);
    const about = deps.index.get('code-security-audit-what-the-code-security-audit-is');
    return { ...say(pasted ? t.codeMoved : t.codeOpened, { sources: [source({ section: about })], open: '/code', code: pasted?.code }), steps: ['Opened the Code security audit'] };
  }

  // ---------- wiring ----------
  const keepWaiting = node => async state => {
    const out = await node(state);
    return { ...out, reply: stillWaiting(out.reply, state.pending, state.lang) };
  };

  function begin({ own, english, pasted, pending, picked, targets }) {
    const says = test => test(own) || test(english);
    if (picked) return 'plan';
    if (pasted || says(wantsCodeAudit)) return 'code';
    if (says(isConnect) && !understand(english, targets)) return 'connect';
    if (!pending) return 'search';
    if (says(isNo)) return 'cancel';
    if (says(isOtherModel) || (pending.need === 'confirm' && says(isYes))) return 'plan';
    // Anything that names no model is a new message.
    if (isQuestion(english) || understand(english, targets) || english.length >= 100) return 'search';
    return says(text => namesModel(text, targets)) ? 'plan' : 'search';
  }

  return new StateGraph(State)
    .addNode('translate', translate)
    .addNode('search', search)
    .addNode('decide', decide)
    .addNode('answer', keepWaiting(answer))
    .addNode('make_plan', plan)
    .addNode('run', run)
    .addNode('results', keepWaiting(results))
    .addNode('models', keepWaiting(models))
    .addNode('code_audit', keepWaiting(codeAudit))
    .addNode('connect', connect)
    .addNode('cancel', async s => ({ ...say(words(s.lang).cancelled), pending: null }))
    .addEdge(START, 'translate')
    .addConditionalEdges('translate', begin, { search: 'search', plan: 'make_plan', connect: 'connect', cancel: 'cancel', code: 'code_audit' })
    .addEdge('search', 'decide')
    .addConditionalEdges('decide', s => s.decision.action, { answer: 'answer', run_tests: 'make_plan', show_results: 'results', list_models: 'models', open_code_audit: 'code_audit' })
    .addConditionalEdges('make_plan', s => (s.plan ? 'run' : 'done'), { run: 'run', done: END })
    .addEdge('answer', END)
    .addEdge('run', END)
    .addEdge('results', END)
    .addEdge('models', END)
    .addEdge('code_audit', END)
    .addEdge('connect', END)
    .addEdge('cancel', END)
    .compile();
}
