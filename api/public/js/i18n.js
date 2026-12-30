// The language of the whole site: English, Hindi or Hinglish.
//
//   t('Sign in')            a fixed text
//   t`${n} files selected`  a text with values in it. Its key is "{0} files selected".
//   ts(text)                a text that came from the server, such as an error
//
// The English text is the key, and lang/hi.js and lang/hinglish.js hold the
// translations. A text without a translation stays in English. npm test lists
// any that are missing. Never pass what a user or an AI wrote to t().
export const LANGUAGES = [
  { id: 'en', name: 'English', short: 'EN', html: 'en' },
  { id: 'hi', name: 'हिंदी', short: 'हिं', html: 'hi' },
  { id: 'hinglish', name: 'Hinglish', short: 'Hing', html: 'hi-Latn' },
];
const KEY = 'btm.lang';
const FORM = 'btm.form';
const inBrowser = typeof document !== 'undefined';

const saved = inBrowser ? localStorage.getItem(KEY) : null;
export const lang = LANGUAGES.some(l => l.id === saved) ? saved : 'en';

let texts = {};
let server = {};
if (lang !== 'en') {
  try {
    ({ texts, server } = await import(`./lang/${lang}.js`));
  } catch (err) {
    console.error('The translation could not be loaded, so the site is in English.', err);
  }
}

export const keyOf = strings => strings.reduce((key, part, i) => `${key}{${i - 1}}${part}`);
export const fill = (text, values) => text.replace(/\{(\d+)\}/g, (_, i) => String(values[i] ?? ''));

export function t(text, ...values) {
  if (typeof text === 'string') return Object.hasOwn(texts, text) ? texts[text] : text;
  const key = keyOf(text);
  return fill(Object.hasOwn(texts, key) ? texts[key] : key, values);
}

// Finds the translation of a server text, also when it has values in it:
// "Only 3 left" matches the key "Only {0} left".
export function makeServerText(table, fixed = {}) {
  const patterns = Object.keys(table).filter(k => k.includes('{'))
    .sort((a, b) => b.replace(/\{\d+\}/g, '').length - a.replace(/\{\d+\}/g, '').length) // the most exact first
    .map(key => {
      const order = [];
      const source = key.split(/\{(\d+)\}/).map((part, i) => {
        if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        order.push(Number(part));
        return '([\\s\\S]*?)';
      }).join('');
      return { key, order, re: new RegExp(`^${source}$`) };
    });
  return function translate(text, depth = 0) {
    if (typeof text !== 'string' || !text) return text;
    if (Object.hasOwn(table, text)) return table[text];
    if (Object.hasOwn(fixed, text)) return fixed[text];
    if (depth > 3) return text;
    for (const { key, order, re } of patterns) {
      const m = text.match(re);
      if (!m) continue;
      const values = [];
      order.forEach((n, i) => { values[n] = translate(m[i + 1], depth + 1); });
      return fill(table[key], values);
    }
    return text;
  };
}
export const ts = makeServerText(server, texts);

// Dates and numbers: undefined means the browser's own style.
export const locale = { en: undefined, hi: 'hi-IN', hinglish: 'en-IN' }[lang];
export const dateTime = d => new Date(d).toLocaleString(locale);

// ---------- Changing the language ----------
// The page loads again in the new language, so every text on it changes at once.
// What was typed is kept, except passwords, API keys and chosen files.
const KEEP = 'input[id]:not([type=password],[type=file],[type=checkbox]), textarea[id], select[id]';
const keepable = el => !/^(guide-)?m-/.test(el.id); // the form with the API key starts again

export function setLanguage(id) {
  if (id === lang || !LANGUAGES.some(l => l.id === id)) return;
  window.dispatchEvent(new Event('btm:language')); // pages can save more
  const fields = [...document.querySelectorAll(KEEP)].filter(keepable).map(el => [el.id, el.value]);
  sessionStorage.setItem(FORM, JSON.stringify({ hash: location.hash, y: window.scrollY, fields }));
  localStorage.setItem(KEY, id);
  localStorage.setItem('btm.guideLang', id); // the AI guide's texts follow
  location.reload();
}

// Called once, when the first page is on the screen.
export function restoreForm() {
  const kept = JSON.parse(sessionStorage.getItem(FORM) ?? 'null');
  sessionStorage.removeItem(FORM);
  if (kept?.hash !== location.hash) return;
  for (const [id, value] of kept.fields) {
    const el = document.getElementById(id);
    if (!el || el.value === value) continue;
    const before = el.value;
    el.value = value;
    if (el.value !== value) { el.value = before; continue; } // an option that is not there (yet)
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  window.scrollTo(0, kept.y);
}
