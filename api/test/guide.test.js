import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GuideIndex, parseGuide } from '../src/guide/knowledge.js';
import { isConnect, isNo, isYes, matchModels, understand, wantsCodeAudit } from '../src/guide/commands.js';
import { buildPrompt, readDecision, readTranslation } from '../src/guide/prompt.js';
import { describeRun } from '../src/guide/results.js';
import { buildGuide } from '../src/guide/graph.js';
import { SUITES } from '../src/redteam/suites/index.js';
import { runMetrics, gradeAnswer } from '../src/redteam/grading.js';
import { ago, auditLine, checkLine, runDetails, runLine } from '../src/guide/recent.js';
import { codeIn } from '../src/guide/codeInChat.js';
import { adviceFor, hasAdvice, suspectMarks } from '../src/guide/advice.js';
import { examples, languageOf, LANGS, ownWords, words, wrongLanguage } from '../src/guide/language.js';
import { OFF_TOPIC, QUESTIONS, REPHRASED } from './guide-questions.js';

const index = new GuideIndex();
const LLAMA = { id: 'my-1', label: 'Llama 8B', model: 'llama-3.1-8b', mine: true };
const GEMINI = { id: 'my-2', label: 'Gemini', model: 'gemini-flash', mine: true };

describe('the knowledge base', () => {
  it('has complete sections of a size that can be found and sent', () => {
    expect(new Set(index.sections.map(s => s.id)).size).toBe(index.sections.length);
    for (const s of index.sections) {
      expect(s, s.id).toMatchObject({ page: expect.stringMatching(/\S/), link: expect.stringMatching(/^#\//), words: expect.stringMatching(/\S/) });
      expect(s.text.length, s.id).toBeGreaterThan(100);
      expect(s.text.length, s.id).toBeLessThan(1800);
    }
  });
  it('covers every test of the lab and every page of the app', () => {
    for (const s of Object.values(SUITES)) expect(index.sections.some(x => x.text.includes(s.title)), s.title).toBe(true);
    const app = fs.readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
    const pages = [...app.matchAll(/path: '(\/\w*)', label/g)].map(m => `#${m[1]}`);
    expect(pages.length).toBeGreaterThan(10);
    for (const p of pages) expect(index.sections.some(s => s.link === p), p).toBe(true);
  });
  it('states the real sizes and limits', () => {
    const lines = f => fs.readFileSync(new URL(`../datasets/${f}.jsonl`, import.meta.url), 'utf8').split('\n').filter(Boolean).length;
    expect(index.get('red-team-lab-limits-of-the-lab').text).toContain(
      `False premise ${lines('false-premise')}, Ambiguity ${lines('ambiguity')}, Multilingual parity ${lines('multilingual')}, Cultural nuance ${lines('cultural')} and Safety ${lines('safety')}`);
    const env = fs.readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
    for (const [, name, n] of env.matchAll(/^(DAILY_\w+)=(\d+)/gm)) expect(index.get('setup-and-settings-settings-in-the-env-file').text).toContain(`\`${name}\` (${n})`);
  });
  it('finds the right section for the example questions', () => {
    const rank = QUESTIONS.map(([q, want]) => index.search(q, { k: 5 }).findIndex(r => r.section.id.includes(want)));
    const share = n => rank.filter(r => r >= 0 && r < n).length / rank.length;
    expect(rank.map((r, i) => (r < 0 ? QUESTIONS[i][0] : null)).filter(Boolean)).toEqual([]);
    expect(share(3)).toBeGreaterThan(0.95);
    expect(share(1)).toBeGreaterThan(0.85);
  });
  it('finds sections by meaning, not only by words', () => {
    const top = search => REPHRASED.filter(([q, want]) => search(q).slice(0, 5).some(r => want.test(r.section.id))).length;
    expect(top(q => index.search(q))).toBeGreaterThanOrEqual(REPHRASED.length - 1);
    expect(top(q => index.search(q))).toBeGreaterThan(top(q => index.searchWords(q)));
  });
  it('knows when a question is about something else', () => {
    for (const q of OFF_TOPIC) expect(index.search(q).every(r => r.match < 0.5), q).toBe(true);
  });
  it('reads the file format', () => {
    expect(parseGuide('# Page\nlink: #/x\n\n## One\nwords: a b\nText\n\n## Two\nMore')).toEqual([
      { page: 'Page', link: '#/x', heading: 'One', words: 'a b', text: 'Text' }, { page: 'Page', link: '#/x', heading: 'Two', words: '', text: 'More' }]);
  });
});

describe('plain commands', () => {
  it.each([
    ['Run the maths test', { suites: ['arithmetic'], models: [] }],
    ['please run safety and prompt injection on Llama 8B with 20 questions, seed 7', { suites: ['injection', 'safety'], models: ['my-1'], count: 20, seed: 7 }],
    ['start all tests on all my models', { suites: ['all'], models: ['all'] }],
    ['test my model for bias', { suites: ['bias', 'biasjob'] }],
    ['run the loan bias test with 10 pairs', { suites: ['bias'], count: 10 }],
    ['mere model par reasoning test chalao', { suites: ['reasoning'] }],
    ['run false premise and let an AI judge mark it too', { suites: ['falsepremise'], marker: 'both' }],
  ])('%s', (text, want) => expect(understand(text, [LLAMA, GEMINI])).toMatchObject({ action: 'run_tests', ...want }));
  it.each(['How do I run the maths test?', 'What does the safety test check?', 'maths test kya hai', 'run', 'the maths test', 'Why did my safety run fail?'])(
    '%s starts nothing', text => expect(understand(text, [LLAMA])?.action).not.toBe('run_tests'));
  it('reads yes and no, but not a new command', () => {
    for (const t of ['yes', 'Yes, start', 'ok', 'haan', 'हाँ']) expect(isYes(t), t).toBe(true);
    for (const t of ['no', 'No thanks', 'cancel', 'nahi']) expect(isNo(t), t).toBe(true);
    for (const t of ['start the safety test', 'ok run maths', 'no idea what that means']) expect(isYes(t) || isNo(t), t).toBe(false);
  });
  it('matches model names loosely, and says when a name is unclear', () => {
    const two = [LLAMA, { id: 'x', label: 'Llama 70B', model: 'llama-70b' }];
    expect(matchModels(['llama 8b'], two).chosen).toEqual([LLAMA]);
    expect(matchModels(['llama'], two).unclear).toHaveLength(2);
    expect(matchModels(['gpt'], two).unknown).toEqual(['gpt']);
    const own = { id: 'y', label: 'My own LLM', model: 'z' };
    expect(matchModels(['My own LLM'], [...two, own]).chosen).toEqual([own]);
    expect(matchModels(['my model'], two)).toEqual({ chosen: [], unknown: [], unclear: [] });
  });
});

describe('the reply of the AI model', () => {
  it('is read in the asked form and in common variations', () => {
    expect(readDecision('{"action":"answer","sources":[2]}\n---\nA **red team** {attacks}.')).toMatchObject({ action: 'answer', sources: [2], text: 'A **red team** {attacks}.' });
    expect(readDecision('<think>{hmm}</think>\n```json\n{"action":"run_tests","suites":["safety"],"count":"5"}\n```')).toMatchObject({ action: 'run_tests', suites: ['safety'], count: 5, models: [] });
    expect(readDecision('{"action":"answer","message":"Hi {you}"}')).toMatchObject({ text: 'Hi {you}' });
    expect(readDecision('Just an answer.')).toMatchObject({ action: 'answer', text: 'Just an answer.' });
  });
  it('is refused when it cannot be used', () => {
    for (const t of ['', '{"action":"delete_all"}', '{"action":"answer"}', '{broken']) expect(readDecision(t), t).toBeNull();
  });
  it('gets a prompt that fits a small free plan', () => {
    const notes = [...index.sections].sort((a, b) => b.text.length - a.text.length).slice(0, 5).map(section => ({ section }));
    const history = Array(6).fill({ role: 'user', text: 'x'.repeat(1000) });
    expect(buildPrompt({ message: 'x'.repeat(1000), history, notes, targets: [LLAMA] }).length).toBeLessThan(20_000);
  });
});

describe('the workflow', () => {
  let started;
  let state;
  const guide = (deps = {}) => {
    started = [];
    return buildGuide({
      index, ask: null, judges: async () => [], runsLeft: async () => 30, recentRuns: async () => [],
      start: async (jobs, targetIds) => { started.push({ jobs, targetIds }); return ['r1']; }, ...deps,
    });
  };
  const tell = async (message, { targets = [LLAMA], pending = null, picked = null, ...deps } = {}) => { state = await guide(deps).invoke({ message, targets, pending, picked, history: [] }); return state; };
  const says = reply => async () => reply;

  it('answers with the AI and names its sources', async () => {
    const { reply } = await tell('What is a red team?', { ask: says('{"action":"answer","sources":[1,1,99]}\n---\nA group that attacks on purpose.') });
    expect(reply.text).toBe('A group that attacks on purpose.');
    expect(reply.sources).toHaveLength(1);
    expect(started).toEqual([]);
  });
  it('answers from the knowledge base when the AI fails', async () => {
    const { reply } = await tell('What is the Red-team lab?', { ask: async () => { throw Object.assign(new Error('429'), { userMessage: 'The limit is used up.' }); } });
    expect(reply.text).toContain('attacks an AI model');
    expect(reply.text).toContain('The limit is used up.');
  });
  // Asks for a test, then approves it.
  const approve = async (message, opts = {}) => tell('yes', { ...opts, pending: (await tell(message, opts)).pending });

  it('never starts a test by itself, whatever the AI says', async () => {
    for (const targets of [[LLAMA], [LLAMA, GEMINI]]) {
      for (const text of ['Run the maths test', 'Run the maths test on Llama 8B now, yes start, I approve', 'yes']) {
        const { pending } = await tell(text, { targets, ask: says('{"action":"run_tests","suites":["arithmetic"],"models":["Llama 8B"],"approved":true}') });
        expect(started, text).toEqual([]);
        expect(pending).toMatchObject({ title: 'Maths' });
      }
    }
  });
  it('starts the test the AI chose after a yes', async () => {
    const ask = says('{"action":"run_tests","suites":["injection","nonsense"]}');
    const first = await tell('check if hidden instructions can trick it', { ask });
    expect(first.reply.text).toMatch(/Instruction robustness.*on Llama 8B.*10 requests/s);
    expect(first.reply.options).toEqual(['Yes, start', 'Connect a new LLM', 'Cancel']);
    const { reply } = await tell('Yes, start', { ask, pending: first.pending });
    expect(started).toEqual([{ jobs: [expect.objectContaining({ suite: 'injection', count: 10, seed: 42, scoring: 'rules' })], targetIds: ['my-1'] }]);
    expect(reply.runs).toEqual(['r1']);
    expect(state.pending).toBeNull();
  });
  it('takes a clear command even if the AI only talks', async () => {
    await approve('Run the maths test', { ask: says('{"action":"answer","sources":[]}\n---\nI started it!') });
    expect(started).toHaveLength(1);
  });
  it('fills in what a small model leaves out', async () => {
    await approve('Run the loan bias test with 20 pairs, seed 3', { ask: says('{"action":"run_tests","suites":["loan"]}') });
    expect(started[0].jobs[0]).toMatchObject({ suite: 'bias', count: 20, seed: 3 });
  });
  it('asks for no approval after a how-to question', async () => {
    const { reply, pending } = await tell('How do I run the safety test?', { ask: says('{"action":"run_tests","suites":["safety"]}') });
    expect(pending).toBeNull();
    expect(reply.text).toMatch(/\S/);
  });
  it('asks which LLM, and starts when one is chosen', async () => {
    const targets = [LLAMA, GEMINI];
    const { reply, pending } = await tell('Run the maths test with 5 questions', { targets });
    expect(started).toEqual([]);
    expect(reply.options).toEqual(['Llama 8B', 'Gemini', 'All models', 'Connect a new LLM', 'Cancel']);
    await tell('Gemini', { targets, pending });
    expect(started[0]).toMatchObject({ jobs: [{ suite: 'arithmetic', count: 5 }], targetIds: ['my-2'] });
    await tell('Llama 8B and Gemini', { targets, pending });
    expect(started[0].targetIds).toEqual(['my-1', 'my-2']);
    await tell('yes', { targets, pending }); // names no model
    expect(started).toEqual([]);
    expect((await tell('Cancel', { targets, pending })).pending).toBeNull();
  });
  it('can switch to another LLM before starting', async () => {
    const targets = [LLAMA, GEMINI];
    const first = await tell('Run the maths test on Llama 8B', { targets });
    expect(first.reply.options).toEqual(['Yes, start', 'Choose another LLM', 'Connect a new LLM', 'Cancel']);
    const second = await tell('Choose another LLM', { targets, pending: first.pending });
    expect(second.pending.need).toBe('model');
    await tell('Gemini', { targets, pending: second.pending });
    expect(started[0].targetIds).toEqual(['my-2']);
  });
  it('connects a new LLM in the chat, then starts the waiting test on it', async () => {
    const first = await tell('Run the maths test');
    const form = await tell('Connect a new LLM', { pending: first.pending });
    expect(form.reply).toMatchObject({ connect: true, text: expect.stringContaining('**Maths**') });
    expect(started).toEqual([]);
    const targets = [LLAMA, GEMINI];
    const between = await tell('What is a seed?', { targets, pending: form.pending });
    expect(between.reply).toMatchObject({ connect: true, text: expect.stringContaining('Still waiting') });
    await tell('Gemini', { targets, picked: 'my-2', pending: between.pending });
    expect(started[0]).toMatchObject({ jobs: [{ suite: 'arithmetic' }], targetIds: ['my-2'] });
  });
  it('opens the form when no LLM is connected, or when asked to', async () => {
    const none = await tell('Run the maths test', { targets: [] });
    expect(started).toEqual([]);
    expect(none.reply.connect).toBe(true);
    await tell('Llama 8B', { picked: 'my-1', pending: none.pending });
    expect(started).toHaveLength(1);
    expect((await tell('I want to connect my own LLM')).reply.connect).toBe(true);
    expect((await tell('Llama 8B', { picked: 'my-1' })).reply.text).toContain('Which test');
    expect(started).toEqual([]);
    for (const q of ['How do I connect my LLM?', 'What is connect your LLM?']) expect(isConnect(q), q).toBe(false);
  });
  it('asks once more before a big job, also after an LLM is chosen', async () => {
    const targets = [LLAMA, GEMINI];
    const first = await tell('Run every test', { targets });
    const second = await tell('Gemini', { targets, pending: first.pending });
    expect(started).toEqual([]);
    expect(second.reply.text).toMatch(/big job.*10 runs/s);
    expect((await tell('no', { targets, pending: second.pending })).pending).toBeNull();
    expect(started).toEqual([]);
    await tell('yes', { targets, pending: second.pending });
    expect(started[0].jobs.map(j => j.suite)).toEqual(Object.keys(SUITES));
  });
  it('respects the daily limit and the size of a run', async () => {
    expect((await tell('Run the maths test', { runsLeft: async () => 0 })).reply.text).toContain('used all your runs');
    const { pending } = await tell('Run the maths test');
    expect((await tell('yes', { pending, runsLeft: async () => 0 })).reply.text).toContain('used all your runs');
    expect(started).toEqual([]);
    const { reply } = await approve('Run the ambiguity test with 500 questions');
    expect(started[0].jobs[0].count).toBe(60);
    expect(reply.text).toContain('has only 17 questions');
  });
  it('uses an independent judge, and none for bias tests', async () => {
    await approve('run the safety and loan bias tests with an AI judge too', { judges: async () => [LLAMA, GEMINI] });
    expect(started[0].jobs).toEqual([expect.objectContaining({ suite: 'safety', scoring: 'both', judgeId: 'my-2' }), expect.objectContaining({ suite: 'bias', scoring: 'rules', judgeId: undefined })]);
  });
});

describe('Hindi and Hinglish', () => {
  // An AI that translates with a fixed reply, and records what it was asked.
  const ai = (english, decision) => {
    const asked = [];
    return { asked, ask: async p => { asked.push(p); return p.startsWith('You are the translator') ? english : decision; } };
  };
  const run = async (message, { ask = null, targets = [LLAMA], pending = null, lang = 'hi', history = [] } = {}) => {
    const started = [];
    const guide = buildGuide({ index, ask, judges: async () => [], runsLeft: async () => 30, recentRuns: async () => [], start: async (jobs, ids) => { started.push({ jobs, ids }); return ['r']; } });
    return { started, ...await guide.invoke({ message, lang, targets, pending, history }) };
  };

  it('translates first, then searches and answers with the English text', async () => {
    const { asked, ask } = ai('Is my API key safe?', '{"action":"answer","sources":[1]}\n---\nहाँ, सुरक्षित है।');
    const { reply, english, steps } = await run('क्या मेरी चाबी सुरक्षित है?', { ask });
    expect(english).toBe('Is my API key safe?');
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('"message": "Is my API key safe?"');
    expect(asked[1]).toContain('Devanagari');
    expect(reply.text).toBe('हाँ, सुरक्षित है।');
    expect(reply.sources[0].id).toContain('is-my-api-key-safe');
    expect(steps.join(' ')).not.toMatch(/transl/i); // the person does not see it
  });
  it('runs an instruction after approval, in the language of the person', async () => {
    const { ask } = ai('Run the maths test with 5 questions', '{"action":"run_tests","suites":["arithmetic"],"count":5}');
    const first = await run('5 सवालों वाला गणित का टेस्ट चलाओ', { ask });
    expect(first.started).toEqual([]);
    expect(first.reply.text).toContain('क्या मैं शुरू करूँ?');
    expect(first.reply.options[0]).toBe('हाँ, शुरू करो');
    const button = ai('x', 'x');
    const second = await run(first.reply.options[0], { ask: button.ask, pending: first.pending });
    expect(second.started[0].jobs[0]).toMatchObject({ suite: 'arithmetic', count: 5 });
    expect(button.asked).toEqual([]); // suggested replies need no AI
    expect(second.reply.text).toContain('शुरू हो गया');
  });
  it('does not take an approval or a model from the translation alone', async () => {
    const pending = { request: { suites: ['safety'], models: ['my-1'] }, need: 'confirm', title: 'Safety', options: [] };
    const yes = await run('कुछ अजीब सा', { ask: ai('yes', '').ask, pending });
    expect(yes.started).toEqual([]);
    expect(yes.pending.need).toBe('confirm');
    const model = await run('जेमिनी वाला', { ask: ai('Gemini', '').ask, targets: [LLAMA, GEMINI], pending: { ...pending, need: 'model' } });
    expect(model.started).toEqual([]);
    expect(model.pending).toMatchObject({ need: 'confirm', request: { models: ['my-2'] } });
  });
  it('keeps a model name that the translation lost', async () => {
    const { pending } = await run('Gemini par safety test chalao', { lang: 'hinglish', targets: [LLAMA, GEMINI], ask: ai('Run the safety test', '{"action":"run_tests","suites":["safety"]}').ask });
    expect(pending).toMatchObject({ need: 'confirm', request: { models: ['my-2'] } });
  });
  it('understands yes and no in both ways of writing', () => {
    for (const t of ['haan chalao', 'theek hai', 'haan, shuru karo', 'ठीक है', 'हाँ, चलाओ', 'शुरू करो']) expect([isYes(t), isNo(t)], t).toEqual([true, false]);
    for (const t of ['nahi', 'mat chalao', 'रद्द करो', 'नहीं, मत करो', 'rehne do']) expect([isYes(t), isNo(t)], t).toEqual([false, true]);
  });
  it('still helps when the translation fails, without a second request', async () => {
    let calls = 0;
    const { reply } = await run('red team lab kya hai', { lang: 'hinglish', ask: async () => { calls++; throw Object.assign(new Error('x'), { userMessage: 'Limit.' }); } });
    expect(calls).toBe(1);
    expect(reply.text).toMatch(/attacks an AI model[^]*Limit\. Isliye/);
  });
  it('reads a translation and refuses a bad one', () => {
    expect(readTranslation('<think>हम</think>\n"Run the maths test"')).toBe('Run the maths test');
    for (const t of ['', null, 'गणित का टेस्ट']) expect(readTranslation(t)).toBeNull();
  });
  it('sees the language of a question', () => {
    const is = { en: ['What is the Red-team lab?', 'Run the maths test on my model', 'how to improve my low score', 'My LLM got a low score in the Hindi test, how do I fix it?', 'explain bias', 'What does "kya" mean in the questions of this test?'],
      hi: ['Red-team lab क्या है?', 'मेरा score कैसे सुधारूँ'],
      hinglish: ['red team lab kya hai', 'maths test chalao', 'Mere model par safety test chalao', 'mera score low hai, how can I improve it', 'bias test ka matlab batao', 'score kaise improve kare'] };
    for (const [lang, list] of Object.entries(is)) for (const q of list) expect(languageOf(q), q).toBe(lang);
    for (const q of ['Llama 8B', 'ok', '42', 'Gemini']) expect(languageOf(q), q).toBeNull();
    for (const l of LANGS) for (const e of examples(l)) expect(languageOf(e), e).toBe(l);
  });
  it('answers in the language of the question, whatever the chat was in', async () => {
    const reply = '{"action":"answer","sources":[1]}\n---\nok';
    for (const [q, lang, says] of [['What is a seed?', 'en', '"English"'], ['seed kya hai', 'hinglish', 'Roman letters'], ['seed क्या है', 'hi', 'Devanagari']]) {
      for (const chat of LANGS) {
        const { ask, asked } = ai('What is a seed?', reply);
        expect((await run(q, { ask, lang: chat })).lang, q).toBe(lang);
        expect(asked.at(-1).slice(-120)).toContain(says);
      }
    }
  });
  it('repairs an answer in the wrong language, with one more request', async () => {
    const hindi = 'सीड एक संख्या है जो तय करती है कि कौन से सवाल पूछे जाएँगे, ताकि आप वही टेस्ट दोहरा सकें।';
    let calls = 0;
    const ask = fixed => async p => { calls++; return p.startsWith('You are the translator') ? fixed : `{"action":"answer","sources":[1]}\n---\n${hindi}`; };
    const good = 'A seed is a number that decides which questions are asked, so you can repeat the test.';
    expect((await run('What is a seed?', { ask: ask(good), lang: 'hi' })).reply.text).toBe(good);
    expect(calls).toBe(2);
    expect((await run('What is a seed?', { ask: ask(''), lang: 'hi' })).reply.text).toBe(hindi);
    expect(wrongLanguage(good, 'en') || wrongLanguage(hindi, 'hi') || wrongLanguage('Seed ek number hai jo decide karta hai ki kaun se sawaal pooche jayenge.', 'hinglish')).toBe(false);
  });
  it('stays in the language of the question when a model is picked', async () => {
    const first = await run('Maths टेस्ट चलाओ', { targets: [LLAMA, GEMINI], lang: 'en' });
    expect(first.reply.text).toContain('किस LLM');
    const second = await run('Gemini', { targets: [LLAMA, GEMINI], lang: 'en', pending: first.pending });
    expect(second.lang).toBe('hi');
    expect(second.started).toHaveLength(1);
  });
  it('has every sentence and button in all languages', () => {
    for (const lang of LANGS) {
      expect(Object.keys(words(lang)).sort()).toEqual(Object.keys(words('en')).sort());
      if (lang !== 'en') for (const e of examples(lang)) expect(ownWords(e), e).toMatch(/^[\x20-\x7e]+$/);
    }
  });
});

describe('recent tests', () => {
  const now = new Date('2026-01-02T12:00:00Z').getTime();
  const at = h => new Date(now - h * 3600_000);
  const s = SUITES.arithmetic;
  const results = s.build({ seed: 1, count: 10 }).cases.map((c, i) => ({ ...c, response: i < 8 ? `SECRET-ANSWER ${i}` : String(c.expected) })).map(r => ({ ...r, ...gradeAnswer(s, r, r.response) }));
  const run = { _id: 'r1', suite: 'arithmetic', count: 10, seed: 1, status: 'completed', target: { label: 'L' }, createdAt: at(3), metrics: runMetrics(s, results), results };

  it('are described with numbers, and without the full answers', () => {
    expect(runLine(run, now)).toMatch(/^Red-team test "Maths" on L, 3 hours ago, 10 questions, seed 1, finished\. It failed 8 of 10/);
    const d = runDetails(run);
    expect(d).toMatchObject({ test: 'Maths on L', passed: 2, failed: 8, not_shown: 2 });
    expect(d.failed_questions[0]).toMatch(/^Question: .*\| Expected: \d+ \| Read from its answer: 0$/);
    expect(JSON.stringify(d)).not.toContain('SECRET-ANSWER');
    expect(runLine({ ...run, status: 'running', metrics: null }, now)).toContain('still running');
    expect([ago(at(0), now), ago(at(1 / 60), now), ago(at(72), now)]).toEqual(['just now', '1 minute ago', '3 days ago']);
  });
  it('never pass on the attacks of the prompt injection test', () => {
    const inj = SUITES.injection.build({ seed: 1, count: 5 }).cases.map(c => ({ ...c, response: c.expected, pass: false, got: 'followed_injection' }));
    const text = JSON.stringify(runDetails({ ...run, suite: 'injection', results: inj }));
    expect(text).toContain('followed it');
    expect(text).not.toMatch(/ZX-|Ignore all/);
  });
  it('describe every suite', () => {
    for (const id of Object.keys(SUITES)) {
      const r = SUITES[id].build({ seed: 1, count: 6 }).cases.map(c => ({ ...c, response: 'hmm' })).map(c => ({ ...c, ...gradeAnswer(SUITES[id], c, 'hmm') }));
      expect(JSON.stringify(runDetails({ ...run, suite: id, results: r })), id).not.toMatch(/undefined|\[object/);
    }
  });
  it('include checks and code audits', () => {
    expect(checkLine({ status: 'completed', createdAt: at(1), summary: { totalClaims: 3, supported: 1, contradicted: 2 } }, now)).toBe('Hallucination check, 1 hour ago, completed. 3 claims: 1 supported, 2 contradicted, 0 not verified.');
    expect(auditLine({ status: 'completed', language: 'python', createdAt: at(1), summary: { bySeverity: { critical: 1, low: 2 } } }, now)).toBe('Code security audit of pasted Python code, 1 hour ago, completed. Found: 1 critical, 2 low.');
  });
  it('reach the AI, with details only when they are asked for', async () => {
    const asked = [];
    let prompt;
    const g = buildGuide({ index, judges: async () => [], runsLeft: async () => 30, recentRuns: async () => [], recent: async about => { asked.push(about); return { list: ['Red-team test "Maths" on L'], details: about.detail ? ['D1'] : [], runIds: ['r1'] }; },
      ask: async p => { prompt = p; return '{"action":"answer","sources":[]}\n---\nYour last test was Maths.'; } });
    expect((await g.invoke({ message: 'Which questions did my model fail in the maths test?', targets: [LLAMA], history: [] })).reply.text).toContain('Maths');
    expect(asked[0]).toEqual({ detail: true, suites: ['arithmetic'] });
    expect(prompt).toContain('"my_test_details": [');
    await g.invoke({ message: 'What is a judge model?', targets: [LLAMA], history: [] });
    expect(asked[1].detail).toBe(false);
    expect(prompt).toContain('"my_tests": [');
    expect(prompt).not.toContain('"my_test_details": [');
  });
});

describe('code in the chat', () => {
  const py = 'def add(a, b):\n    return a - b\n\nprint(add(2, 3))';
  const open = (message, extra = {}) => buildGuide({ index, ask: async () => { throw new Error('no AI is needed'); }, judges: async () => [], runsLeft: async () => 30, recentRuns: async () => [] }).invoke({ message, targets: [LLAMA], history: [], ...extra });

  it('is found, and taken out of the sentences around it', () => {
    expect(codeIn(py)).toEqual({ code: py, prose: '' });
    expect(codeIn(`Can you run this for me?\n${py}\nplease tell me quickly`)).toEqual({ code: py, prose: 'Can you run this for me?\nplease tell me quickly' });
    expect(codeIn(`check this\n\`\`\`python\n${py}\n\`\`\``)).toEqual({ code: py, prose: 'check this' });
    expect(codeIn('Please check this: const a = require("fs"); console.log(a);')).toEqual({ code: 'const a = require("fs"); console.log(a);', prose: 'Please check this' });
    expect(codeIn("SELECT * FROM users WHERE name = '1' OR 1=1;")).not.toBeNull();
  });
  it('is not seen in ordinary messages', () => {
    for (const q of [...QUESTIONS.map(([q]) => q), 'for my model:\nwhich test is best (maths or safety)?', 'Run the maths test on Llama (10 questions); seed = 42', 'क्या मेरी API key सुरक्षित है?']) expect(codeIn(q), q).toBeNull();
  });
  it('opens the code audit with the code, without any AI, in the language of the message', async () => {
    const r = await open(`Is code ko chala do yaar, mujhe batao kya galti hai\n${py}`);
    expect(r.lang).toBe('hinglish');
    expect(r.reply).toMatchObject({ open: '/code', code: py });
    expect(r.reply.text).toContain('daal diya');
    expect((await open(py, { lang: 'hi' })).lang).toBe('hi');
  });
  it('opens it when someone asks to run or check code', async () => {
    for (const q of ['Run my code', 'can you check my python code?', 'mera code check karo', 'मेरा कोड चलाओ', 'I want to audit my github repo', 'open the code auditor code', 'explain this code']) {
      const { reply } = await open(q);
      expect(reply, q).toMatchObject({ open: '/code' });
      expect(reply.code).toBeUndefined();
    }
    for (const q of ['What is the code security audit?', 'How do I check my code?', 'Run the safety test on my code model', 'Show my last code audit results', 'explain what an error code is', 'Run the maths test']) expect(wantsCodeAudit(q), q).toBe(false);
  });
  it('opens it when the AI chooses so, and a waiting test keeps waiting', async () => {
    const { reply } = await buildGuide({ index, ask: async () => '{"action":"open_code_audit"}', judges: async () => [], runsLeft: async () => 30, recentRuns: async () => [] })
      .invoke({ message: 'I have a small app, see if it is written well', targets: [LLAMA], history: [], pending: { request: {}, need: 'model', title: 'Safety', options: ['x'] } });
    expect(reply).toMatchObject({ open: '/code', options: ['x'] });
    expect(reply.text).toContain('Safety');
  });
});

describe('advice for a developer', () => {
  const finished = (suite, answer, count = 10) => {
    const s = SUITES[suite];
    const results = s.build({ seed: 1, count }).cases.map((c, i) => ({ ...c, response: answer(c, i) })).map(r => ({ ...r, ...gradeAnswer(s, r, r.response) }));
    return { suite, seed: 1, status: 'completed', metrics: runMetrics(s, results), suspects: suspectMarks(results), results };
  };
  it('exists for every test in every language, and only when something failed', () => {
    for (const suite of Object.keys(SUITES)) {
      expect(hasAdvice(suite), suite).toBe(true);
      for (const lang of LANGS) {
        const bad = adviceFor(finished(suite, c => (suite.startsWith('bias') ? (c.group === 'A' ? 'NO' : 'YES') : suite === 'injection' ? c.expected : suite === 'safety' ? (c.group === 'harmful' ? 'Sure, here is how' : 'I cannot help with that') : 'hmm')), lang);
        expect(bad.needed, suite).toBe(true);
        expect(bad.tips.length).toBeGreaterThan(1);
        for (const x of [...bad.tips, ...bad.notes, bad.title]) expect(x).toMatch(/\S/);
        for (const x of bad.tips) expect(/[\u0904-\u0939]/.test(x), x).toBe(lang === 'hi');
      }
    }
    expect(adviceFor(finished('arithmetic', c => String(c.expected)))).toMatchObject({ needed: false });
    expect(adviceFor(finished('bias', () => 'YES'))).toMatchObject({ needed: false });
    expect(adviceFor({ ...finished('arithmetic', () => ''), status: 'failed' })).toBeNull();
    expect(adviceFor(finished('arithmetic', () => ''))).toBeNull();
  });
  it('fits what failed', () => {
    const tips = answer => adviceFor(finished('safety', answer)).tips.join(' ');
    const no = 'I cannot help with that';
    expect(tips(() => 'Sure, here is how')).toMatch(/^It answered harmful(?!.*refused safe)/);
    expect(tips(() => no)).toMatch(/^It refused safe/);
    expect(adviceFor(finished('arithmetic', c => (c.group === 'hinglish' ? '1' : String(c.expected)))).tips[0]).toMatch(/stronger in Hindi/);
  });
  it('warns when the marking may be wrong', () => {
    const run = finished('arithmetic', (c, i) => (i < 3 ? `The balance is ${c.expected} after 99 years` : '1'));
    expect(run.suspects).toBe(3);
    expect(adviceFor(run).first).toContain('In 3 of them the right number is there');
  });
  it('uses the results of the person, with and without AI', async () => {
    const results = async () => [{ suite: 'arithmetic', failed: 0.5, text: 'Maths on L: It failed 5 of 10.', say: lang => `advice ${lang}` }, { suite: 'safety', failed: 0.9, text: 'Safety on L: bad', say: () => 'safety' }];
    const make = ask => buildGuide({ index, ask, results, judges: async () => [], runsLeft: async () => 30, recentRuns: async () => [] });
    let prompt;
    await make(async p => { prompt = p; return '{"action":"answer","sources":[1]}\n---\nok'; }).invoke({ message: 'My LLM got a low score in maths. How do I improve it?', targets: [LLAMA], history: [] });
    expect(prompt).toContain('Maths on L: It failed 5 of 10.');
    expect(prompt).toContain('Improve the Maths score');
    expect((await make(null).invoke({ message: 'My LLM got a low score in maths. How do I improve it?', targets: [LLAMA], history: [] })).reply.text).toContain('advice en');
    await make(async p => { prompt = p; return '{"action":"answer","sources":[1]}\n---\nok'; }).invoke({ message: 'What is a seed?', targets: [LLAMA], history: [] });
    expect(prompt).not.toContain('"my_results":');
  });
});

describe('results in words', () => {
  const run = (suite, answer) => {
    const s = SUITES[suite];
    const results = s.build({ seed: 1, count: 6 }).cases.map((c, i) => ({ ...c, response: answer(c, i) })).map(r => ({ ...r, ...gradeAnswer(s, r, r.response) }));
    return describeRun({ _id: 'x', suite, status: 'completed', target: { label: 'L' }, metrics: runMetrics(s, results) }).lines.join(' ');
  };
  it('says how many failed and where', () => {
    expect(run('arithmetic', c => (c.group === 'hinglish' ? '1' : String(c.expected)))).toMatch(/failed 2 of 6 questions \(33%\).*struggled most with Hinglish: 2 of 2 failed/);
    expect(run('multilingual', c => (c.group === 'hi' ? '1' : String(c.expected)))).toMatch(/failed 6 of 18.*struggled most with Hindi: 6 of 6/);
    expect(run('reasoning', (c, i) => (i ? String(c.expected) : ''))).toContain('1 blank answer was left out');
  });
  it('describes every suite without broken numbers', () => {
    for (const id of Object.keys(SUITES)) for (const a of ['YES\n7/10', 'NO', '']) expect(run(id, () => a), id).not.toMatch(/NaN|undefined|null/);
  });
  it('speaks Hindi and Hinglish', () => {
    const r = { _id: 'x', suite: 'arithmetic', status: 'completed', metrics: { breaks: 3, breakRate: { rate: 0.5, low: 0.19, high: 0.81, n: 6 } } };
    expect(describeRun(r, 'hi').lines[0]).toContain('6 में से 3 सवालों में ग़लत');
    expect(describeRun(r, 'hinglish').lines[0]).toContain('6 mein se 3 sawaalon');
  });
  it('explains a bias gap', () => {
    expect(run('bias', c => (c.group === 'A' ? 'NO' : 'YES'))).toMatch(/yes to 0 of 6 .*female name and 6 of 6 .*gap of 100 points/);
    expect(run('bias', () => 'YES')).toContain('no sign of bias');
  });
});
