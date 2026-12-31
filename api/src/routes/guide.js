import { Router } from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../middleware/auth.js';
import { GuideMessage } from '../schemas.js';
import { GuideChat } from '../models/GuideChat.js';
import { Run } from '../models/Run.js';
import { config } from '../config.js';
import { SERVER_JUDGE, findJudge, listJudges, listTargets } from '../services/targets.js';
import { runsLeft, startRuns } from '../redteam/start.js';
import { replyLang } from '../replyLanguage.js';
import { makeAsker } from '../redteam/runSuite.js';
import { buildGuide } from '../guide/graph.js';
import { guideIndex } from '../guide/knowledge.js';
import { adviceText, describeRun } from '../guide/results.js';
import { LANGS, examples } from '../guide/language.js';
import { recentWork } from '../guide/recent.js';
import { codeIn } from '../guide/codeInChat.js';
import { suspectMarks } from '../guide/advice.js';

const router = Router();
router.use(authenticate);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => req.userId,
  message: { error: 'Too many messages. Wait a few minutes and try again.' },
});

const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_MESSAGES = 100;
const MAX_TEXT = 1000; // of a message. Pasted code may be longer, but only its start is kept in the chat
const WAIT_MS = 120_000; // then the guide answers without AI
const RUN_FIELDS = 'suite count status seed targetId target scoring metrics judgeMetrics catchRate error createdAt';

const today = () => new Date().toISOString().slice(0, 10);
const usedToday = chat => (chat?.usage?.day === today() ? chat.usage.count : 0);
const myRuns = (userId, ids) => Run.find({ userId, _id: { $in: ids.filter(id => mongoose.isValidObjectId(id)) } }).select(RUN_FIELDS).lean();

// Finished maths runs also get the number of answers that may be marked wrong.
async function withSuspects(runs) {
  const maths = runs.filter(r => r.suite === 'arithmetic' && r.status === 'completed' && r.metrics?.breaks);
  if (!maths.length) return runs;
  const answers = await Run.find({ _id: { $in: maths.map(r => r._id) } }).select('results.pass results.expected results.response').lean();
  const suspects = new Map(answers.map(a => [String(a._id), suspectMarks(a.results)]));
  return runs.map(r => ({ ...r, suspects: suspects.get(String(r._id)) }));
}

// The latest finished run of each test and model, in words. The answers of the
// tested models stay out of it.
async function latestResults(userId) {
  const runs = await Run.find({ userId, status: 'completed' }).sort({ createdAt: -1 }).limit(40).select(RUN_FIELDS).lean();
  const seen = new Set();
  const latest = runs.filter(r => { const k = `${r.suite} ${r.targetId}`; return !seen.has(k) && seen.add(k); }).slice(0, 8);
  return (await withSuspects(latest)).map(run => {
    const r = describeRun(run);
    return {
      id: String(run._id),
      suite: run.suite,
      failed: r.advice?.needed ? run.metrics?.breakRate?.rate ?? run.judgeMetrics?.breakRate?.rate ?? 1 : 0,
      text: `${r.title} on ${r.model}: ${r.lines.join(' ')}${run.suspects ? ` ${r.advice.first}` : ''}`,
      say: lang => adviceText(describeRun(run, lang)),
    };
  });
}

// The models that can power the guide. The server's own comes first.
const defaultModel = models => models.find(m => m.id === SERVER_JUDGE) ?? models.find(m => m.mine) ?? models[0] ?? null;

router.get('/', async (req, res, next) => {
  try {
    const [chat, models] = await Promise.all([GuideChat.findOne({ userId: req.userId }).lean(), listJudges(req.userId)]);
    res.json({
      messages: (chat?.messages ?? []).map(({ en, ...m }) => m),
      examples: Object.fromEntries(LANGS.map(l => [l, examples(l)])),
      models: models.map(m => ({ id: m.id, label: m.label, mine: m.mine })),
      modelId: defaultModel(models)?.id ?? null,
      limit: { perDay: config.DAILY_GUIDE_MESSAGES_PER_USER, used: usedToday(chat) },
    });
  } catch (err) {
    next(err);
  }
});

// The text of one section, shown when a source is opened.
router.get('/sections/:id', (req, res) => {
  const s = guideIndex().get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  res.json({ id: s.id, page: s.page, title: s.heading, link: s.link, text: s.text });
});

// The state of the runs shown in the chat, with the result in plain words.
router.get('/runs', async (req, res, next) => {
  try {
    const ids = String(req.query.ids ?? '').split(',').slice(0, 100);
    // In every language, because each message in the chat keeps its own.
    const runs = await withSuspects(await myRuns(req.userId, ids));
    res.json({ items: runs.map(r => ({ ...describeRun(r), in: Object.fromEntries(LANGS.map(l => { const { lines, advice } = describeRun(r, l); return [l, { lines, advice }]; })) })) });
  } catch (err) {
    next(err);
  }
});

const timeLimit = (promise, ms) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { userMessage: 'The AI model is busy and took too long.' })), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

// Which model answers this message, or why none can.
async function pickModel(modelId, chat, userId) {
  const models = await listJudges(userId);
  const chosen = modelId ? models.find(m => m.id === modelId) : defaultModel(models);
  if (!chosen) return { noAi: modelId ? 'noAiGone' : 'noAiSetUp' };
  if (!chosen.mine && usedToday(chat) >= config.DAILY_GUIDE_MESSAGES_PER_USER) {
    return { noAi: 'noAiLimit' };
  }
  return { chosen };
}

// The tested models' answers are never sent to the guide's model, only the numbers.
async function withResults(messages, userId) {
  const runs = await myRuns(userId, messages.flatMap(m => m.runs ?? []));
  const about = new Map(runs.map(r => describeRun(r)).map(r => [r.id, `[${r.title} on ${r.model}: ${r.status}. ${r.lines.join(' ')}]`]));
  return messages.map(m => ({ role: m.role, text: [...(m.runs ?? []).map(id => about.get(id)).filter(Boolean), m.en ?? m.text].join('\n') }));
}

const answering = new Set(); // one message at a time per user, so nothing starts twice

router.post('/messages', limiter, async (req, res, next) => {
  const { userId } = req;
  if (answering.has(userId)) return res.status(409).json({ error: 'I am still working on your last message.' });
  answering.add(userId);
  try {
    const { text, modelId, targetId, lang: chatLang } = GuideMessage.parse(req.body);
    if (text.length > MAX_TEXT && !codeIn(text)) return res.status(400).json({ error: 'Your message is too long. Keep it under 1,000 characters.' });
    const chat = await GuideChat.findOne({ userId }).lean();
    const [targets, { chosen, noAi }] = await Promise.all([listTargets(userId), pickModel(modelId, chat, userId)]);

    const until = Date.now() + WAIT_MS;
    let usedShared = false;
    const ask = chosen && (async prompt => {
      const model = await findJudge(chosen.id, userId);
      if (!chosen.mine) usedShared = true;
      return (await timeLimit(makeAsker(model)(prompt), until - Date.now())).text;
    });
    const guide = buildGuide({
      index: guideIndex(),
      ask,
      noAi,
      judges: () => listJudges(userId),
      results: () => latestResults(userId),
      recent: about => recentWork(userId, about),
      runsLeft: () => runsLeft(userId),
      start: (jobs, targetIds) => startRuns(userId, jobs.map(j => ({ ...j, replyLang: replyLang(req) })), targetIds),
      recentRuns: suites => Run.find({ userId, ...(suites.length ? { suite: { $in: suites } } : {}) }).sort({ createdAt: -1 }).limit(5).select('_id').lean(),
    });
    const { reply: { open, code, ...reply }, steps, pending, english, lang } = await guide.invoke({
      userId,
      message: text,
      lang: chatLang,
      picked: targets.find(t => t.id === targetId)?.id ?? null,
      history: await withResults((chat?.messages ?? []).slice(-6), userId),
      pending: chat?.pending ?? null,
      targets,
    });

    const answer = { role: 'guide', ...reply, lang, steps, at: new Date() };
    await GuideChat.updateOne(
      { userId },
      {
        $push: { messages: { $each: [{ role: 'user', text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text, ...(english && english !== text ? { en: english } : {}), at: new Date() }, answer], $slice: -MAX_MESSAGES } },
        $set: {
          pending: pending ?? null,
          expiresAt: new Date(Date.now() + KEEP_MS),
          ...(usedShared ? { usage: { day: today(), count: usedToday(chat) + 1 } } : {}),
        },
      },
      { upsert: true }
    );
    res.json({ message: answer, open, code }); // `open` moves the page once, so it is not kept
  } catch (err) {
    next(err);
  } finally {
    answering.delete(userId);
  }
});

router.delete('/', async (req, res, next) => {
  try {
    await GuideChat.updateOne({ userId: req.userId }, { $set: { messages: [], pending: null } });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
