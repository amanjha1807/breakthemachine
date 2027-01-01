// Cuts a document into passages that each make sense on their own:
//  - a passage never crosses a heading, and it remembers the headings it stands under,
//    so "Up to 12 days a year" is still known to be about "Sick leave"
//  - sentences and table rows are never cut in half (unless one is longer than a passage)
//  - when a long section is cut, the last sentence is repeated in the next passage
//  - running titles and page numbers of a PDF are left out
//  - page numbers are kept, so that a verdict can cite "handbook.pdf, page 4"
const TERMINATED = /[.!?।:;]["')\]”’]*$/;
const ABBREVIATION = /(?:^|[\s(])(?:Dr|Mr|Mrs|Ms|Prof|St|No|Rs|Fig|Sec|Art|vs|etc|approx|e\.g|i\.e|Inc|Ltd|Co|डॉ|\p{Lu})\.$/u;
const BULLET = /^(?:[-*•▪◦‣–]|\d{1,2}[.)]|\(?[a-z]\))\s+/i;
const MAX_HEADING = 80;

export function sentences(text) {
  const out = [];
  for (const part of text.split(/(?<=[.!?।]["')\]”’]*)\s+/)) {
    if (out.length && ABBREVIATION.test(out.at(-1))) out[out.length - 1] += ` ${part}`;
    else if (part) out.push(part);
  }
  return out;
}

// "Name: Asha; Leave: 24" says more on its own than "Asha,24".
export const rowText = (header, cells) =>
  cells.map((c, i) => [header?.[i]?.trim(), c.trim()]).filter(([, c]) => c).map(([k, c]) => (k ? `${k}: ${c}` : c)).join('; ');

// The first and last lines that come back on most pages: running titles, "Page 3 of 12".
function repeatedLines(pages) {
  if (pages.length < 3) return () => false;
  const same = s => s.replace(/\d+/g, '#').toLowerCase();
  const edges = lines => new Set([...lines.slice(0, 2), ...lines.slice(-2)].map(same));
  const count = new Map();
  for (const p of pages) for (const l of edges(p.lines.filter(Boolean))) count.set(l, (count.get(l) ?? 0) + 1);
  const repeated = new Set([...count].filter(([, n]) => n >= Math.max(3, pages.length * 0.5)).map(([l]) => l));
  return (line, lines) => repeated.has(same(line)) && edges(lines.filter(Boolean)).has(same(line));
}

// The level of a heading (1 = biggest), or 0 for normal text. Only Markdown marks its
// headings; elsewhere a heading is a short line without a full stop, above longer text.
function headingLevel(line, before, after) {
  const md = line.match(/^(#{1,6})\s+\S/);
  if (md) return md[1].length;
  if (line.length > MAX_HEADING || TERMINATED.test(line) || /^[-*•|]/.test(line) || !/\p{L}{2}/u.test(line)) return 0;
  const numbered = line.match(/^(\d{1,2}(?:\.\d{1,2})+)\.?\s+\p{L}/u);
  if (numbered) return numbered[1].split('.').length + 6;
  const freeBefore = !before || TERMINATED.test(before) || /^#/.test(before) || (/^\d{1,2}[.)]\s/.test(line) && before.length < 60);
  const words = line.split(/\s+/).length;
  if (!freeBefore || !after || words > 9 || /[,=]/.test(line) || !/^(?:\d{1,2}[.)]\s+)?[\p{Lu}\p{Lo}]/u.test(line)) return 0;
  return after.length > line.length && (after.length > 40 || TERMINATED.test(after)) && !/^#/.test(after) ? 7 : 0;
}

// The document as a list of { text, page, path, para }: one sentence or row each.
// `path` holds the headings above it, `para` is true where a new paragraph starts.
function toUnits(pages, rows) {
  const units = [];
  const all = pages.map(({ page, text }) => ({
    page: page ?? null,
    lines: text.replace(/\r/g, '').split('\n').map(l => l.replace(/[^\S\n]+/g, ' ').trim()),
  }));
  const isRepeated = repeatedLines(all);
  const lines = all.flatMap(p => p.lines.filter(l => !l || !isRepeated(l, p.lines)).map(text => ({ text, page: p.page })));

  let path = []; // [{ level, text, page, used }]
  let open = null; // the paragraph being read: [{ text, page }]
  let table = null; // the header cells of a Markdown table
  const names = () => path.map(p => p.text);
  const close = () => {
    if (!open) return;
    path.forEach(p => { p.used = true; });
    // Each sentence gets the page on which it starts.
    const text = open.map(l => l.text).join(' ');
    let at = 0;
    sentences(text).forEach((s, i) => {
      let end = 0;
      const line = open.find(l => (end += l.text.length + 1) > at) ?? open.at(-1);
      units.push({ text: s, page: line.page, path: names(), para: i === 0 });
      at += s.length + 1;
    });
    open = null;
  };
  const setHeading = (level, text, page) => {
    close();
    // A heading with nothing below it is text too: nothing of the document gets lost.
    for (const p of path.filter(x => x.level >= level && !x.used)) units.push({ text: p.text, page: p.page, path: [], para: true });
    // "4.2 Expenses" belongs to "4. Money", not to an earlier heading without a number.
    const chapter = level > 7 ? text.match(/^\d+/)[0] : null;
    path = path.filter(x => x.level < level && (!chapter || x.level < 7 || x.text.match(/^\d+/)?.[0] === chapter));
    if (text) path.push({ level, text, page, used: false });
  };

  lines.forEach(({ text: line, page }, i) => {
    if (rows) {
      if (line) units.push({ text: line, page, path: [], para: true });
      return;
    }
    if (!line) { if (lines[i + 1]?.page === page) close(); table = null; return; }
    if (/^\|.*\|$/.test(line)) {
      close();
      const cells = line.slice(1, -1).split('|').map(c => c.trim());
      if (!table) { table = cells; return; }
      if (cells.every(c => /^:?-+:?$/.test(c))) return;
      path.forEach(p => { p.used = true; });
      units.push({ text: rowText(table, cells), page, path: names(), para: true });
      return;
    }
    table = null;
    const level = headingLevel(line, lines[i - 1]?.text, lines[i + 1]?.text || lines[i + 2]?.text);
    if (level) return setHeading(level, line.replace(/^#+\s+/, ''), page);
    // Lines of one paragraph are joined again; items of a list stay apart.
    const last = open?.at(-1).text;
    const goesOn = last && !BULLET.test(line) && (/^[\p{Ll}\p{Lo}(]/u.test(line) || last.length > 55) && !/:$/.test(last);
    if (!goesOn) close();
    (open ??= []).push({ text: line, page });
  });
  setHeading(0, null, null);
  return units;
}

// A sentence longer than a whole passage is cut between words.
function splitLong(unit, size) {
  if (unit.text.length <= size) return [unit];
  const parts = [];
  let rest = unit.text;
  while (rest.length > size) {
    const space = rest.lastIndexOf(' ', size);
    const cut = space > size * 0.5 ? space : size;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return [...parts, rest].filter(Boolean).map((text, i) => ({ ...unit, text, para: unit.para && i === 0 }));
}

// Returns [{ i, page, heading, text }]. `rows`: every line stands alone (CSV, JSON).
export function chunkPages(pages, { size = 600, overlap = 160, maxChunks = 6000, rows = false } = {}) {
  const chunks = [];
  let now = [];
  const length = list => list.reduce((n, u) => n + u.text.length + 1, -1);
  const flush = () => {
    if (!now.length) return;
    const heading = now[0].path.join(' › ').slice(0, 200) || null;
    const text = now.map((u, i) => (i && u.para ? '\n' : i ? ' ' : '') + u.text).join('');
    if (text.length + (heading?.length ?? 0) >= 20) chunks.push({ i: chunks.length, page: now[0].page, heading, text });
  };
  for (const unit of toUnits(pages, rows).flatMap(u => splitLong(u, size))) {
    if (chunks.length >= maxChunks) return chunks;
    const sameSection = now.length && now[0].path.join('\n') === unit.path.join('\n');
    if (now.length && (!sameSection || length(now) + 1 + unit.text.length > size)) {
      flush();
      // Repeat the end of this passage, but only if there is room for it.
      const tail = [];
      while (sameSection && !rows && tail.length < now.length - 1) {
        const next = [now[now.length - 1 - tail.length], ...tail];
        if (length(next) > overlap || length(next) + 1 + unit.text.length > size) break;
        tail.unshift(next[0]);
      }
      now = tail;
    }
    now.push(unit);
  }
  if (chunks.length < maxChunks) flush();
  return chunks;
}
