import fs from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import * as hi from '../public/js/lang/hi.js';
import * as hinglish from '../public/js/lang/hinglish.js';
import { fill, keyOf, makeServerText } from '../public/js/i18n.js';
import { scanWithRules } from '../src/codeaudit/rules.js';
import { SUITES } from '../src/redteam/suites/index.js';
import { inLanguage, replyLang } from '../src/replyLanguage.js';

const require = createRequire(import.meta.url);
const espree = createRequire(require.resolve('eslint'))('espree');
const LANGS = { hi, hinglish };
const holes = s => [...new Set(s.match(/\{\d+\}/g) ?? [])];
const missing = (list, table) => list.filter(k => !Object.hasOwn(table, k));

// Every text that the pages pass to t().
function usedTexts() {
  const keys = new Set();
  const dir = new URL('../public/js/', import.meta.url);
  const files = ['', 'pages/'].flatMap(d => fs.readdirSync(new URL(d || '.', dir)).filter(f => f.endsWith('.js')).map(f => d + f));
  for (const file of files) {
    if (file === 'i18n.js') continue;
    (function walk(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return void n.forEach(walk);
      if (n.type === 'TaggedTemplateExpression' && n.tag.name === 't') keys.add(keyOf(n.quasi.quasis.map(q => q.value.cooked)));
      if (n.type === 'CallExpression' && n.callee.name === 't') {
        if (n.arguments[0].type !== 'Literal') throw new Error(`${file}: t() needs a fixed text, so that it can be translated`);
        keys.add(n.arguments[0].value);
      }
      for (const [k, v] of Object.entries(n)) if (k !== 'range') walk(v);
    })(espree.parse(fs.readFileSync(new URL(file, dir), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' }));
  }
  return [...keys];
}

describe.each(Object.entries(LANGS))('translations: %s', (id, { texts, server }) => {
  it('has every text of the pages, and nothing that is no longer used', () => {
    const used = usedTexts();
    expect(used.length).toBeGreaterThan(900);
    expect(missing(used, texts)).toEqual([]);
    expect(missing(Object.keys(texts), Object.fromEntries(used.map(k => [k, 1])))).toEqual([]);
  });

  it('keeps the values that are filled in', () => {
    for (const [en, text] of [...Object.entries(texts), ...Object.entries(server)]) {
      expect(text.trim(), en).not.toBe('');
      expect(holes(en), `"${en}" has no such value: ${text}`).toEqual(expect.arrayContaining(holes(text)));
      // Only a plural ending, as in "{0} file{1}", may be left out.
      const plural = new Set([...en.matchAll(/[a-z)](\{\d+\})/g)].map(m => m[1]));
      expect(holes(en).filter(x => !holes(text).includes(x) && !plural.has(x)), `${en} | ${text}`).toEqual([]);
    }
  });

  it('covers the test names, the code rules and the errors of the server', () => {
    const src = f => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    const quoted = [];
    for (const m of src('codeaudit/rules.js').matchAll(/^\s+(?:title|why|fix): '((?:[^'\\]|\\.)*)'/gm)) quoted.push(m[1].replace(/\\'/g, "'"));
    for (const m of src('codeaudit/eslint.js').matchAll(/'CWE-\d+', '([^']+)'\]/g)) quoted.push(m[1]);
    for (const f of fs.readdirSync(new URL('../src/routes/', import.meta.url))) {
      for (const m of src(`routes/${f}`).matchAll(/error: '([^']+)'/g)) quoted.push(m[1]);
    }
    for (const m of (src('net/safeFetch.js') + src('net/modelUrl.js')).matchAll(/UnsafeUrlError\('([^'\\]+)'\)/g)) quoted.push(m[1]);
    expect(quoted.length).toBeGreaterThan(120);
    expect(missing(quoted, server)).toEqual([]);
    expect(missing(Object.values(SUITES).flatMap(s => [s.title, s.category]), server)).toEqual([]);
  });

  it('is the same list for the server texts in both languages', () => {
    expect(Object.keys(server)).toEqual(Object.keys(hi.server));
  });
});

it('Hindi is written in Devanagari and Hinglish in the Latin alphabet', () => {
  const words = Object.entries(hi.texts).filter(([en]) => en.replace(/\{\d+\}/g, '').split(/\s+/).length > 8);
  expect(words.filter(([, text]) => !/\p{Script=Devanagari}/u.test(text)).map(([en]) => en).filter(en => !en.startsWith('Problem Statement') && !en.startsWith('Judge {0}'))).toEqual([]);
  const latin = [...Object.values(hinglish.texts), ...Object.values(hinglish.server)].join(' ').replace(/हिन्दी|हिंदी/g, '');
  expect(latin.match(/\p{Script=Devanagari}+/gu) ?? []).toEqual([]);
});

describe('texts from the server', () => {
  const table = { 'Not found': 'नहीं मिला', 'Only {0} left': 'सिर्फ़ {0} बचे', 'Saved, but {0} said: {1}': '{1} ({0})', 'Busy.': 'व्यस्त।' };
  const ts = makeServerText(table, { Settings: 'सेटिंग्स' });

  it('translates fixed texts, texts with values, and a text inside a text', () => {
    expect(ts('Not found')).toBe('नहीं मिला');
    expect(ts('Settings')).toBe('सेटिंग्स');
    expect(ts('Only 3 left')).toBe('सिर्फ़ 3 बचे');
    expect(ts('Saved, but Groq said: Busy.')).toBe('व्यस्त। (Groq)');
  });

  it('leaves everything else as it is', () => {
    for (const x of ['A sentence from an AI.', '', null, undefined, 7]) expect(ts(x)).toBe(x);
    expect(fill('{0} of {1}', [1])).toBe('1 of ');
  });

  it('translates a real finding of the code scanner', () => {
    const [f] = scanWithRules('const password = "hunter2hunter2";\n', 'javascript').findings ?? scanWithRules('const password = "hunter2hunter2";\n', 'javascript');
    const real = makeServerText(hi.server);
    for (const x of [f.title, f.why, f.fix]) expect(real(x)).toMatch(/\p{Script=Devanagari}/u);
  });
});

describe('the language of AI-written explanations', () => {
  const req = value => ({ get: name => (name === 'X-Language' ? value : undefined) });

  it('comes from the site, and is English when it is missing or unknown', () => {
    expect(replyLang(req('hi'))).toBe('hi');
    expect(replyLang(req('hinglish'))).toBe('hinglish');
    for (const x of [undefined, 'fr', '__proto__', 'constructor']) expect(replyLang(req(x))).toBe('en');
  });

  it('does not change an English prompt', () => {
    const prompt = 'Explain in plain, simple English.';
    for (const x of ['en', undefined, 'fr', 'constructor']) expect(inLanguage(prompt, x, 'explanation')).toBe(prompt);
    expect(inLanguage(prompt, 'hi', 'explanation')).toContain('write explanation in plain, simple Hindi');
  });
});
