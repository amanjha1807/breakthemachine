// Finds links in the text and pairs each with the sentence it sits in.
const URL_RE = /https?:\/\/[^\s<>"'()[\]]+/g;

export function citationsIn(text, max = 5) {
  const found = [];
  for (const sentence of text.split(/(?<=[.!?।])\s+/)) {
    for (const m of sentence.matchAll(URL_RE)) {
      if (found.length >= max) return found;
      const url = m[0].replace(/[.,;:]+$/, '');
      const claim = sentence
        .replace(URL_RE, '')
        .replace(/\(\s*\)|\[\s*\]/g, '') // brackets left empty by removing the link
        .replace(/[\s.,;:]+$/, '')
        .trim();
      if (claim.length >= 3) found.push({ url, claim });
    }
  }
  return found;
}
