import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { SUITES } from '../redteam/suites/index.js';
import { canJudge } from '../redteam/judge.js';
import { isNo, isQuestion, isYes, matchModels, suiteName, understand } from './commands.js';
import { buildPrompt, readDecision } from './prompt.js';

// The AI guide as a LangGraph workflow. One message goes through it once:
//
//   START ─┬─ (reply to the guide's own question) ───────────────► plan ─┬─► run ─► END
//          └─► search ─► decide ─┬─► answer ─► END                 ▲     └─► END (asks something)
//                                ├─► results ─► END                │
//                                ├─► models ─► END                 │
//                                └─► run_tests ────────────────────┘
//
// The AI is used only in "decide". It cannot start anything itself: "plan" checks
// its choice in code, and "run" uses the same function as the red-team lab.

export const DEFAULTS = { count: 10, seed: 42 };
const MAX_REQUESTS = 60; // more than this, or more runs than MAX_RUNS: ask first
const MAX_RUNS = 3;

const last = () => Annotation({ reducer: (_, b) => b, default: () => null });
const State = Annotation.Root({
  // Given at the start.
  userId: last(),
  message: last(),
  history: last(), // earlier messages: [{ role, text }]
  pending: last(), // what the guide asked in its last message: { request, need }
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
  const connect = () => ({ sources: [source({ section: deps.index.get('connect-your-llm-how-to-connect-a-model-step-by-step') })] });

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
    // A question the guide asked before is dropped: the person moved on.
    return { decision, problem, pending: null, steps: [`Decided to ${what}${problem ? ' (without AI)' : ''}`] };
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

  // ---------- plan: turn the choice into runs that may be started ----------
  async function plan({ message, pending, decision, targets }) {
    let request = decision;
    let confirmed = false;
    if (!decision && pending) {
      request = pending.request;
      if (pending.need === 'confirm') confirmed = true;
      else request = { ...request, models: [message] };
    }
    const checked = async () => {
      if (!targets.length) return say('There is no model to test yet. Connect your model first, and then ask me again.', connect());

      const wanted = request.suites.includes('all') ? Object.keys(SUITES) : [...new Set(request.suites)].filter(id => Object.hasOwn(SUITES, id));
      if (!wanted.length) {
        return say('Which test should I run? You can pick one, or tell me what your AI is used for.',
          { options: ['Run the maths test', 'Run the reasoning test', 'Run the safety test', 'Run the prompt injection test'] });
      }

      // Which model? Asked only when there is a real choice.
      const { chosen, unknown, unclear } = matchModels(request.models ?? [], targets);
      const mine = targets.filter(t => t.mine);
      const models = chosen.length ? chosen : targets.length === 1 ? targets : mine.length === 1 ? mine : [];
      if (unknown.length || unclear.length || !models.length) {
        const from = unclear.length ? unclear : targets;
        const why = unknown.length ? `I do not know a model called ${list(unknown.map(u => `"${u}"`))}. ` : '';
        return {
          ...say(`${why}Which model should I test with ${list(wanted.map(suiteName))}?`, { options: [...from.slice(0, 6).map(t => t.label), ...(from.length > 1 && !unclear.length ? ['All models'] : [])] }),
          pending: { request: { ...request, suites: wanted }, need: 'model' },
        };
      }

      const notes = [];
      const asked = request.count ?? DEFAULTS.count;
      const count = Math.min(60, Math.max(5, asked));
      if (count !== asked) notes.push(`A run can have 5 to 60 questions, so I use ${count}.`);
      const seed = request.seed ?? DEFAULTS.seed;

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
      const left = await deps.runsLeft();
      if (runs > left) {
        return say(left ? `That would be ${runs} runs, but you can start only ${left} more in the current 24 hours. Choose fewer tests or models.`
          : 'You have used all your runs for the current 24 hours. Try again later.');
      }
      const what = `${list(wanted.map(suiteName))} on ${list(models.map(m => m.label))}`;
      if (!confirmed && (requests > MAX_REQUESTS || runs > MAX_RUNS)) {
        return {
          ...say(`This is a big job: ${what}, ${count} questions each. That is ${runs} run${runs === 1 ? '' : 's'} and about ${requests} requests to the AI provider. On a free plan it can take a while, or use up the daily limit. Shall I start?`, { options: ['Yes, start', 'No'] }),
          pending: { request: { ...request, suites: wanted, models: models.map(m => m.id) }, need: 'confirm' },
        };
      }
      return { plan: { jobs, targetIds: models.map(m => m.id), what, count, seed, requests, judge: jobs.some(j => j.judgeId) ? judge : null, marker: request.marker, notes } };
    };
    // Whatever was asked before is settled now, unless this step asks again.
    return { pending: null, ...(await checked()), steps: ['Checked the test, model, size and daily limit'] };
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
    if (!targets.length) return say('You have not connected a model yet.', connect());
    return say(`You can test ${targets.length === 1 ? 'this model' : 'these models'}:\n\n${targets.map(t => `- **${t.label}** (${t.model})${t.mine ? '' : ', set up on this server'}`).join('\n')}`,
      { options: [`Run the reasoning test on ${targets[0].label}`] });
  }

  // ---------- wiring ----------
  function begin({ message, pending, targets }) {
    if (!pending) return 'search';
    if (pending.need === 'confirm') return isYes(message) ? 'plan' : isNo(message) ? 'cancel' : 'search';
    // The guide asked "Which model?". Anything that names no model is a new message.
    if (isNo(message)) return 'cancel';
    const { chosen, unclear } = matchModels([message], targets);
    return (chosen.length || unclear.length) && !understand(message, targets) && message.length < 100 ? 'plan' : 'search';
  }

  return new StateGraph(State)
    .addNode('search', search)
    .addNode('decide', decide)
    .addNode('answer', answer)
    .addNode('make_plan', plan)
    .addNode('run', run)
    .addNode('results', results)
    .addNode('models', models)
    .addNode('cancel', async () => ({ ...say('Okay, I did not start anything.'), pending: null }))
    .addConditionalEdges(START, begin, { search: 'search', plan: 'make_plan', cancel: 'cancel' })
    .addEdge('search', 'decide')
    .addConditionalEdges('decide', s => s.decision.action, { answer: 'answer', run_tests: 'make_plan', show_results: 'results', list_models: 'models' })
    .addConditionalEdges('make_plan', s => (s.plan ? 'run' : 'done'), { run: 'run', done: END })
    .addEdge('answer', END)
    .addEdge('run', END)
    .addEdge('results', END)
    .addEdge('models', END)
    .addEdge('cancel', END)
    .compile();
}
