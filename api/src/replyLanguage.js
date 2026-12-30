// The site can be used in English, Hindi or Hinglish. Fixed texts are translated in
// the browser (public/js/lang), but sentences that an AI writes for a report have to
// be written in the right language to begin with.
export const REPLY_LANGS = ['en', 'hi', 'hinglish'];

// The browser sends the language of the site with every request.
export function replyLang(req) {
  const lang = req.get('X-Language');
  return REPLY_LANGS.includes(lang) ? lang : 'en';
}

const NAMES = {
  hi: 'plain, simple Hindi, in Devanagari script',
  hinglish: 'plain, simple Hinglish (everyday Hindi written in the Latin alphabet, with common English words)',
};

export const languageName = lang => (Object.hasOwn(NAMES, lang ?? '') ? NAMES[lang] : 'plain English');

// Adds the language to a system prompt. English prompts stay exactly as they are,
// so results that were measured with them stay valid.
export function inLanguage(prompt, lang, fields) {
  if (!Object.hasOwn(NAMES, lang ?? '')) return prompt;
  return `${prompt.replaceAll('plain, simple English', NAMES[lang])}
Language: write ${fields} in ${NAMES[lang]}. Keep names, numbers, code and technical terms as they are.
Everything else, such as the JSON field names and their fixed values, stays exactly as described above.`;
}
