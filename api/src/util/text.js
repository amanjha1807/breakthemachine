// Small text helpers shared by the verifier and the red-team oracles.
// They understand Devanagari digits (०-९) and Indian digit grouping (1,00,000).

export function toAsciiDigits(s) {
  return String(s ?? '').replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966));
}

// Content words of 3+ characters. \p{M} keeps Hindi vowel signs inside words.
export function words(s) {
  return new Set(toAsciiDigits(s).toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []);
}

// Very common words that say nothing about the topic. Used when matching a
// claim to a source, so "the" and "was" cannot make an off-topic page look relevant.
const STOP = new Set([
  'the', 'and', 'was', 'were', 'are', 'for', 'with', 'that', 'this', 'from', 'has', 'have', 'had',
  'its', 'his', 'her', 'their', 'which', 'who', 'not', 'but', 'also', 'into', 'than', 'then', 'been',
  'है', 'हैं', 'था', 'थे', 'और', 'में', 'की', 'के', 'का', 'को', 'से', 'पर', 'यह', 'वह',
]);

// Names in the text: capitalised words, lower-cased. Hindi has no capitals, so none are found there.
export function namesIn(s) {
  return (String(s ?? '').match(/(?<![\p{L}\p{M}\p{N}])\p{Lu}[\p{L}\p{M}\p{N}]+/gu) ?? [])
    .map(w => w.toLowerCase())
    .filter(w => !STOP.has(w));
}

// Search terms in order, with repeats (for BM25). Two-letter terms are kept so
// short words like "UN" or Hindi "भी" still count; stop words are dropped.
export function terms(s) {
  return (toAsciiDigits(s).toLowerCase().match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? []).filter(w => !STOP.has(w));
}

// A light stemmer, so "tests", "tested" and "testing" all find "test".
export function stem(w) {
  if (!/^[a-z]{4,}$/.test(w)) return w;
  return w.replace(/ies$/, 'y').replace(/(ing|ed|es|s)$/, (m, end, at) => (at >= 3 && !/ss$/.test(w) ? '' : m)).replace(/(.)\1$/, '$1').replace(/e$/, '');
}

export function contentWords(s) {
  return new Set([...words(s)].filter(w => !STOP.has(w)));
}

// Every number in the text, in order. "1,00,000" -> 100000, "2.5" -> 2.5.
export function numbersIn(s) {
  return [...toAsciiDigits(s).matchAll(/\d+(?:,\d{2,3})*(?:\.\d+)?/g)].map(m =>
    Number(m[0].replace(/,/g, ''))
  );
}
