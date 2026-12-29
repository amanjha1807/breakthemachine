import fs from 'node:fs';
import { Bm25Index } from '../rag/bm25.js';
import { terms } from '../util/text.js';
import { loadEmbedder, similarity } from './embed.js';

// What the AI guide knows: the Markdown files in api/guide, cut into one passage
// per "## Heading". The format is described in api/guide/README.md.
const DIR = new URL('../../guide/', import.meta.url);

export function parseGuide(markdown) {
  const [head, ...parts] = markdown.replace(/\r/g, '').split(/^## /m);
  const page = head.match(/^# (.+)$/m)?.[1].trim() ?? '';
  const link = head.match(/^link: (.+)$/m)?.[1].trim() ?? null;
  return parts.map(part => {
    const [heading, ...lines] = part.split('\n');
    const words = lines[0]?.startsWith('words:') ? lines.shift().slice(6).trim() : '';
    return { page, link, heading: heading.trim(), words, text: lines.join('\n').trim() };
  });
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function loadSections(dir = DIR) {
  return fs.readdirSync(dir).filter(f => /^\d.*\.md$/.test(f)).sort()
    .flatMap(f => parseGuide(fs.readFileSync(new URL(f, dir), 'utf8')))
    .map(s => ({ id: slug(`${s.page} ${s.heading}`), ...s }));
}

// Question words and polite words say nothing about the subject.
const FILLER = new Set(('is am be do does did what whats how why when where who which can could should would will shall may i me my mine we our us you your it an of to in on at by or if as so any some there '
  + 'about tell explain describe please want need know give show find get let use using used example mean means work works help hi hello hey thanks ok yes no '
  + 'kya hai hain ka ki ke ko se mein main mera meri mere aap tum yeh ye wo kaise kyon kyun batao bataiye samjhao karo kare karna karta hota hoti chahiye mujhe liye aur '
  + 'क्या कैसे क्यों कौन बताओ बताइए मुझे मेरा मेरे आप यह करें करना होता').split(' '));

// A light stemmer, so "tests", "tested" and "testing" all find "test".
export function stem(w) {
  if (!/^[a-z]{4,}$/.test(w)) return w;
  return w.replace(/ies$/, 'y').replace(/(ing|ed|es|s)$/, (m, end, at) => (at >= 3 && !/ss$/.test(w) ? '' : m)).replace(/(.)\1$/, '$1').replace(/e$/, '');
}
const keywords = (s, keepAll) => terms(s.replace(/red[\s-]team/gi, 'redteam')).filter(w => keepAll || !FILLER.has(w)).map(stem);

// Headings and extra words count more than the text itself.
const HEADING = 3;
const WORDS = 2;

// "How do I ..." is best answered by steps, "What is ..." by a description.
const KINDS = [
  [/\bhow (?:do|can|to|should) (?:i |we )?|\bkaise\b|कैसे/i, /: How to /],
  [/^\s*(?:what|tell me about|explain)\b|\bkya hai\b|क्या है/i, /^Words explained|: What .* is$| test\b/],
];

// Two searches are added up: by meaning (vectors) and by words (BM25). Vectors find
// other ways to say the same; words find exact names such as JWT_SECRET.
const CLOSE = 0.4; // a section this similar is about the question

export class GuideIndex {
  constructor(sections = loadSections()) {
    this.sections = sections;
    this.embed = loadEmbedder();
    this.vectors = new Map(sections.map(s => [s, [this.embed(`${s.page}. ${s.heading}. ${s.words}`), this.embed(s.text)]]));
    this.byId = new Map(sections.map(s => [s.id, s]));
    this.index = new Bm25Index(sections.map(s => ({
      section: s,
      text: [...Array(HEADING).fill(`${s.page} ${s.heading}`), ...Array(WORDS).fill(s.words), s.text].flatMap(t => keywords(t, true)).join(' '),
    })));
  }

  get(id) { return this.byId.get(id) ?? null; }

  // [{ section, score, match }], best first. A `match` below 0.5 means that the
  // section is probably about something else.
  search(question, { k = 5, context = '' } = {}) {
    const byWords = this.searchWords(question, { context });
    const best = byWords[0] ? { score: byWords[0].score, sure: Math.min(1, 0.4 + byWords[0].match) } : null;
    const words = new Map(byWords.map(f => [f.section, f]));
    const asked = this.embed(question);
    const before = context ? this.embed(context) : null;
    const near = (v, [title, text]) => (similarity(v, title) + similarity(v, text)) / 2;
    return [...this.vectors].map(([section, v]) => {
      const alike = near(asked, v);
      const w = words.get(section);
      return {
        section,
        score: alike + (before ? 0.35 * near(before, v) : 0) + (w ? (w.score / best.score) * best.sure : 0),
        match: Math.max(w?.match ?? 0, alike >= CLOSE ? 0.5 : 0),
      };
    }).sort((x, y) => y.score - x.score).slice(0, k);
  }

  // The same by words only. `match` is the share of the question's key words that
  // the section has.
  // `context` is the question before this one. It helps with follow-ups such as
  // "and how do I start it?", but counts less.
  searchWords(question, { k = Infinity, context = '' } = {}) {
    const found = new Map();
    const add = (text, weight) => {
      const q = [...new Set(keywords(text))];
      for (const { passage: { section }, score, shared } of this.index.search(q.join(' '), { k: Infinity, minShared: 1 })) {
        const match = shared / q.length;
        const old = found.get(section) ?? { section, score: 0, match: 0 };
        found.set(section, { section, score: old.score + score * weight * (0.5 + match / 2), match: Math.max(old.match, match) });
      }
    };
    // "Who are you?" has no key words left, so it gets the general sections.
    add(keywords(question).length ? question : 'chatbot guide audience platform features', 1);
    if (context) add(context, 0.35);
    const kind = KINDS.find(([asked]) => asked.test(question))?.[1];
    return [...found.values()]
      .map(f => (kind?.test(`${f.section.page}: ${f.section.heading}`) ? { ...f, score: f.score * 1.25 } : f))
      .sort((x, y) => y.score - x.score).slice(0, k);
  }
}

let shared;
export const guideIndex = () => (shared ??= new GuideIndex());
