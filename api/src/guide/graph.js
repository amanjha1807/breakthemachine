import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { SUITES } from '../redteam/suites/index.js';
import { canJudge } from '../redteam/judge.js';
import { isConnect, isNo, isOtherModel, isQuestion, isYes, matchModels, modelsIn, suiteName, understand } from './commands.js';
import { buildPrompt, readDecision } from './prompt.js';

// The AI guide as a LangGraph workflow. One message goes through it once:
//
//   START ─┬─ (the person approves, or picks a model) ───────────► plan ─┬─► run ─► END
//          ├─ (wants to connect a model) ─► connect ─► END         ▲     └─► END (asks for approval)
//          └─► search ─► decide ─┬─► answer ─► END                 │
//                                ├─► results ─► END                │
//                                ├─► models ─► END                 │
//                                └─► run_tests ────────────────────┘
//
// No test starts without the person's approval. A request always ends in a question
// ("Which LLM?" or "Shall I start?"), which is saved as `pending`. Only the person's
// reply to it can reach "run". The AI is used only in "decide", so it cannot approve.

export const DEFAULTS = { count: 10, seed: 42 };
const MAX_REQUESTS = 60; // more than this, or more runs than MAX_RUNS, is a big job
const MAX_RUNS = 3;

const CONNECT = 'Connect a new LLM';
const OTHER = 'Choose another LLM';
const TESTS = ['Run the maths test', 'Run the reasoning test', 'Run the safety test', 'Run the prompt injection test'];
const KEY_NOTE = 'Your API key goes only into this form. Please do not type it in the chat.';

const last = () => Annotation({ reducer: (_, b) => b, default: () => null });
const State = Annotation.Root({
  // Given at the start.
  userId: last(),
  message: last(),
  history: last(), // earlier messages: [{ role, text }]
  picked: last(), // id of the model the person has just connected in the chat
  pending: last(), // the test that waits for approval: { request, need: 'model' or 'confirm', title, options, connect }
  targets: last(), // models that can be tested
  // Filled in on the way.
  notes: last(),
  decision: last(),
  problem: last(), // why the AI was not used
  plan: last(),
  reply: last(), // { text, sources, runs, options }
  steps: Annotation({ reducer: (a, b) => [...a, ...b], default: () => [] }),
});

const list = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const say = (text, more = {}) => ({ reply: { text, sources: [], runs: [], options: [], ...more } });
const source = ({ section: s }) => ({ id: s.id, page: s.page, title: s.heading, link: s.link });

// How many requests one run sends to the tested model.
const requestsFor = (suite, { seed, count }) => SUITES[suite].build({ seed, count }).cases.length;

// deps: { index, ask(prompt) or null, judges(), runsLeft(), start(jobs, targetIds), recentRuns(suites) }
// They come from routes/guide.js, and from the tests.
export function buildGuide(deps) {
  const howTo = () => ({ sources: [source({ section: deps.index.get('connect-your-llm-how-to-connect-a-model-step-by-step') })] });
  // A test that waits for approval keeps waiting while the person asks something else.
  const stillWaiting = (reply, p) => (p?.title ? { ...reply, text: `${reply.text}\n\nStill waiting for you: **${p.title}**. ${p.connect ? 'Connect your LLM below.' : p.need === 'confirm' ? 'Shall I start it?' : 'Which LLM should I test?'}`, options: p.options, connect: p.connect } : reply);

  // ---------- search: find the parts of the knowledge base that fit ----------
  async function search({ message, history }) {
    const before = (history ?? []).filter(m => m.role === 'user').at(-1)?.text ?? '';
    return { notes: deps.index.search(message, { k: 5, context: before }), steps: ['Searched the knowledge base'] };
  }

  // ---------- decide: a question, or something to do? ----------
  async function decide({ message, history, notes, targets }) {
    const plain = understand(message, targets); // what simple rules make of it
    let decision = null;
    let problem = null;
    if (deps.ask) {
      try {
        decision = readDecision(await deps.ask(buildPrompt({ message, history: history ?? [], notes, targets })));
        if (!decision) problem = 'The AI model did not reply in the form it was asked for.';
      } catch (err) {
        problem = err.userMessage ?? 'The AI model could not be reached.';
      }
    } else problem = deps.noAi ?? 'No AI model is set up for the guide.';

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
    decision ??= plain ?? { action: 'answer', text: '', sources: [] };
    const what = { answer: 'answer a question', run_tests: 'run a test', show_results: 'show results', list_models: 'list models' }[decision.action];
    return { decision, problem, steps: [`Decided to ${what}${problem ? ' (without AI)' : ''}`] };
  }

  // ---------- answer ----------
  async function answer({ decision, notes, problem }) {
    if (decision.text) {
      const used = [...new Set(decision.sources)].map(n => notes[n - 1]).filter(Boolean);
      return { ...say(decision.text, { sources: used.map(source) }), steps: ['Answered from the knowledge base'] };
    }
    // Without AI: show the best section as it is, and offer the next ones.
    const good = notes.filter(n => n.match >= 0.5);
    const why = problem ? `\n\n*${problem} So this comes straight from my knowledge base.*` : '';
    if (!good.length) {
      return say(`I could not find that in what I know about BreakTheMachine. Try other words, or pick one of these.${why}`,
        { options: ['What is BreakTheMachine?', 'Which test should I choose?', 'How do I connect my model?'] });
    }
    const [best, ...others] = good;
    return {
      ...say(`**${best.section.heading}**\n\n${best.section.text}${why}`, { sources: [source(best)], options: others.slice(0, 3).map(n => n.section.heading) }),
      steps: ['Answered from the knowledge base'],
    };
  }

  // ---------- plan: turn the choice into runs, and get the person's approval ----------
  async function plan({ message, pending, picked, decision, targets }) {
    let request = decision;
    let approved = false; // said yes to exactly this job
    let choseModel = false; // answered "Which LLM?", which is approval too, unless the job is big
    if (!decision) {
      if (!pending) return { ...say('Your LLM is connected. Which test should I run on it?', { options: TESTS }), steps: ['Connected the model'] };
      request = pending.request;
      if (picked) {
        request = { ...request, models: [picked] };
        choseModel = true;
      } else if (isOtherModel(message)) request = { ...request, models: [], choose: true };
      else if (pending.need === 'confirm' && isYes(message)) approved = true;
      else {
        const named = matchModels([message], targets).chosen.length ? [] : modelsIn(message, targets);
        request = { ...request, models: named.length ? named : [message] };
        choseModel = true;
      }
    }
    const checked = async () => {
      const wanted = request.suites.includes('all') ? Object.keys(SUITES) : [...new Set(request.suites)].filter(id => Object.hasOwn(SUITES, id));
      if (!wanted.length) return say('Which test should I run? You can pick one, or tell me what your AI is used for.', { options: TESTS });
      const left = await deps.runsLeft();
      if (!left) return say('You have used all your runs for the current 24 hours. Try again later.');

      const notes = [];
      const asked = request.count ?? DEFAULTS.count;
      const count = Math.min(60, Math.max(5, asked));
      if (count !== asked) notes.push(`A run can have 5 to 60 questions, so I use ${count}.`);
      const seed = request.seed ?? DEFAULTS.seed;
      const title = wanted.length === Object.keys(SUITES).length ? `all ${wanted.length} tests` : list(wanted.map(suiteName));
      const size = `${count} ${wanted.every(id => id.startsWith('bias')) ? 'pairs' : 'questions'}${wanted.length > 1 ? ' each' : ''}`;
      // Ends the message with a question. Only the person's reply can go on from here.
      const ask = (text, need, options, models, connect) => ({
        ...say(text, { options, connect }),
        pending: { request: { ...request, choose: undefined, suites: wanted, models }, need, title, options, connect },
      });

      if (!targets.length) return ask(`You asked for **${title}**, ${size}. You have no LLM connected yet. Connect one here, and I start the test on it.\n\n${KEY_NOTE}`, 'model', ['Cancel'], [], true);

      // Which model? The person decides, also when only one is connected.
      const { chosen, unknown, unclear } = matchModels(request.models ?? [], targets);
      const models = chosen.length ? chosen : targets.length === 1 && !request.choose ? targets : [];
      if (unknown.length || unclear.length || !models.length) {
        const from = unclear.length ? unclear : targets;
        const why = unknown.length ? `I do not know a model called ${list(unknown.map(u => `"${u}"`))}. ` : '';
        return ask(`${why}You asked for **${title}**, ${size}. Which LLM should I test? Choose one that is already connected, or connect a new one.`, 'model',
          [...from.slice(0, 6).map(t => t.label), ...(from.length > 1 && !unclear.length ? ['All models'] : []), CONNECT, 'Cancel'], []);
      }

      // Who marks: a judge only where the test allows one.
      let judge = null;
      if (['judge', 'both'].includes(request.marker)) {
        const judges = await deps.judges();
        const independent = judges.filter(j => !models.some(m => m.model === j.model));
        judge = independent[0] ?? judges[0] ?? null;
        if (judge && !independent.length) notes.push(`"${judge.label}" will mark its own answers, because there is no other judge. Models tend to be too kind to themselves.`);
        if (!judge) notes.push('There is no model that can be the judge, so the built-in rules mark the answers.');
      }
      const jobs = wanted.map(suite => ({ suite, seed, count, scoring: judge && canJudge(suite) ? request.marker : 'rules', judgeId: judge && canJudge(suite) ? judge.id : undefined }));
      if (judge && jobs.some(j => j.scoring === 'rules')) notes.push('The bias tests are marked by a statistical test, not by a judge.');

      const sizes = jobs.map(j => ({ ...j, requests: requestsFor(j.suite, j) }));
      for (const j of sizes) if (j.requests < count) notes.push(`${suiteName(j.suite)} has only ${j.requests} questions, so all of them are asked.`);
      const requests = sizes.reduce((s, j) => s + j.requests + (j.judgeId ? Math.ceil(j.requests / 5) : 0), 0) * models.length;
      const runs = jobs.length * models.length;
      if (runs > left) return say(`That would be ${runs} runs, but you can start only ${left} more in the current 24 hours. Choose fewer tests or models.`);

      const what = `${title} on ${list(models.map(m => m.label))}`;
      const big = requests > MAX_REQUESTS || runs > MAX_RUNS;
      if (!approved && (big || !choseModel)) {
        return ask([
          `${big ? 'This is a big job. ' : ''}You asked for **${what}**: ${size}, ${runs > 1 ? `${runs} runs and ` : ''}about ${requests} requests to the AI provider.${big ? ' On a free plan it can take a while, or use up the daily limit.' : ''}`,
          ...notes,
          'Shall I start?',
        ].join('\n\n'), 'confirm', ['Yes, start', ...(targets.length > 1 ? [OTHER] : []), CONNECT, 'Cancel'], models.map(m => m.id));
      }
      return { plan: { jobs, targetIds: models.map(m => m.id), what, count, seed, requests, judge: jobs.some(j => j.judgeId) ? judge : null, marker: request.marker, notes } };
    };
    // Whatever waited before is settled now, unless this step asks again.
    const result = { pending: null, ...(await checked()) };
    return { ...result, steps: ['Checked the test, model, size and daily limit', result.plan ? 'You approved it' : result.pending ? 'Waiting for your approval' : 'Nothing to start'] };
  }

  // ---------- connect: the form for a new model, in the chat ----------
  async function connect({ pending }) {
    const text = pending ? `Connect your LLM here. When it answers, I start **${pending.title}** on it.` : 'Connect your LLM here. After that, tell me which test to run on it.';
    return {
      ...say(`${text}\n\n${KEY_NOTE}`, { connect: true, options: pending ? ['Cancel'] : [] }),
      pending: pending && { ...pending, need: 'model', connect: true, options: ['Cancel'] },
      steps: ['Opened the form to connect a model'],
    };
  }

  // ---------- run ----------
  async function run({ plan: p }) {
    const pairs = p.jobs.every(j => j.suite.startsWith('bias'));
    let ids;
    try {
      ids = await deps.start(p.jobs, p.targetIds);
    } catch (err) {
      if (!(err.status < 500)) throw err;
      return { ...say(`I could not start it. ${err.message}`), steps: ['The run could not be started'] };
    }
    const marked = !p.judge ? 'the built-in rules' : `${p.marker === 'both' ? 'the built-in rules and ' : ''}the AI judge ${p.judge.label}`;
    return {
      ...say([
        `Started: **${p.what}**. ${p.count} ${pairs ? 'pairs' : 'questions'}${p.jobs.length > 1 ? ' each' : ''}, seed ${p.seed}, marked by ${marked}. The result appears here when it is ready.`,
        ...p.notes,
      ].join('\n\n'), { runs: ids }),
      steps: [`Started ${ids.length} run${ids.length === 1 ? '' : 's'}`],
    };
  }

  // ---------- results and models ----------
  async function results({ decision }) {
    const suites = (decision.suites ?? []).filter(id => Object.hasOwn(SUITES, id));
    const runs = await deps.recentRuns(suites);
    if (!runs.length) return say(suites.length ? `You have no runs of ${list(suites.map(suiteName))} yet.` : 'You have no runs yet.', { options: [`Run the ${(suites[0] ? suiteName(suites[0]) : 'reasoning').toLowerCase()} test`] });
    return { ...say(runs.length === 1 ? 'Here is your latest run.' : `Here are your latest ${runs.length} runs.`, { runs: runs.map(r => String(r._id)) }), steps: ['Read your latest runs'] };
  }

  async function models({ targets }) {
    if (!targets.length) return say('You have not connected a model yet.', { ...howTo(), options: [CONNECT] });
    return say(`You can test ${targets.length === 1 ? 'this model' : 'these models'}:\n\n${targets.map(t => `- **${t.label}** (${t.model})${t.mine ? '' : ', set up on this server'}`).join('\n')}`,
      { options: [`Run the reasoning test on ${targets[0].label}`] });
  }

  // ---------- wiring ----------
  const keepWaiting = node => async state => {
    const out = await node(state);
    return { ...out, reply: stillWaiting(out.reply, state.pending) };
  };

  function begin({ message, pending, picked, targets }) {
    if (picked) return 'plan';
    if (isConnect(message) && !understand(message, targets)) return 'connect';
    if (!pending) return 'search';
    if (isNo(message)) return 'cancel';
    if (isOtherModel(message) || (pending.need === 'confirm' && isYes(message))) return 'plan';
    // Anything that names no model is a new message.
    if (isQuestion(message) || understand(message, targets) || message.length >= 100) return 'search';
    const { chosen, unclear } = matchModels([message], targets);
    return chosen.length || unclear.length ? 'plan' : 'search';
  }

  return new StateGraph(State)
    .addNode('search', search)
    .addNode('decide', decide)
    .addNode('answer', keepWaiting(answer))
    .addNode('make_plan', plan)
    .addNode('run', run)
    .addNode('results', keepWaiting(results))
    .addNode('models', keepWaiting(models))
    .addNode('connect', connect)
    .addNode('cancel', async () => ({ ...say('Okay, I did not start anything.'), pending: null }))
    .addConditionalEdges(START, begin, { search: 'search', plan: 'make_plan', connect: 'connect', cancel: 'cancel' })
    .addEdge('search', 'decide')
    .addConditionalEdges('decide', s => s.decision.action, { answer: 'answer', run_tests: 'make_plan', show_results: 'results', list_models: 'models' })
    .addConditionalEdges('make_plan', s => (s.plan ? 'run' : 'done'), { run: 'run', done: END })
    .addEdge('answer', END)
    .addEdge('run', END)
    .addEdge('results', END)
    .addEdge('models', END)
    .addEdge('connect', END)
    .addEdge('cancel', END)
    .compile();
}
