// Splits document text into overlapping passages that start and end on whole
// words, preferring paragraph and sentence breaks. Page numbers are kept so a
// verdict can cite "handbook.pdf, page 4".
const SENTENCE_END = /[.!?।]\s+/g;

export function chunkPages(pages, { size = 900, overlap = 150, maxChunks = 4000 } = {}) {
  const chunks = [];
  for (const { page, text } of pages) {
    const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    let start = 0;
    while (start < clean.length && chunks.length < maxChunks) {
      let end = Math.min(clean.length, start + size);
      if (end < clean.length) {
        // Prefer to end at a paragraph, then a sentence, then a space.
        const window = clean.slice(start, end);
        const para = window.lastIndexOf('\n\n');
        let sentence = -1;
        for (const m of window.matchAll(SENTENCE_END)) sentence = m.index + m[0].length;
        const space = window.lastIndexOf(' ');
        const cut = [para, sentence, space].find(i => i > size * 0.5);
        if (cut) end = start + cut;
      }
      const piece = clean.slice(start, end).trim();
      if (piece.length >= 20) chunks.push({ i: chunks.length, page: page ?? null, text: piece });
      if (end >= clean.length) break;
      // Step back for overlap, then forward to the next word start.
      let next = Math.max(start + 1, end - overlap);
      while (next < end && !/\s/.test(clean[next - 1])) next++;
      start = next;
    }
  }
  return chunks;
}
