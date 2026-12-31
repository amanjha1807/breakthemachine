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

// Code is explained in Hinglish on the Hindi site too: that is how people here talk
// about code, and the technical words stay the ones they will meet elsewhere.
export const codeReplyLang = req => (replyLang(req) === 'hi' ? 'hinglish' : replyLang(req));

// A long English prompt with one line about the language at the end is easily answered
// in English. So this says it first and last, with an example.
export function explainIn(prompt, lang, fields) {
  if (lang !== 'hinglish') return inLanguage(prompt, lang, fields);
  return `LANGUAGE OF YOUR REPLY: HINGLISH. The reader does not read English well.
${inLanguage(prompt, lang, fields)}
Before you answer, check: every sentence in ${fields} must be Hinglish, not English and not Devanagari.
Right: "Loop 1 se start hota hai, isliye list ka pehla item chhoot jaata hai."
Wrong: "The loop starts at 1, so the first item is skipped."`;
}

const HINDI_WORDS = new Set('hai hain ka ki ke ko se mein nahi nahin aur yeh ye woh kya kyun hota hoti hote karta karti karte karo karein kar isliye agar jab bhi koi apna aap hum tha thi raha rahe rahi jaata jaati jaise liye wala wali diya gaya gayi ek usse isse iska iski uska'.split(' '));

// Did the AI really write Hinglish? Most Hinglish sentences are a quarter small Hindi
// words or more, and English ones have none.
export function isHinglish(text) {
  if ((text.match(/[\u0900-\u097F]/g) ?? []).length > text.length / 10) return false;
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.length < 8 || words.filter(w => HINDI_WORDS.has(w)).length / words.length > 0.08;
}
