// Makes a model's answer readable: Markdown (headings, lists, bold, code, tables)
// and simple LaTeX maths ("$$A = P(1 + r)^t$$").
//
// formatAnswer(text) returns a plain tree: strings and { tag, kids } nodes. It
// never builds HTML, and tags come only from the list in this file. The page
// turns strings into text nodes, so an answer cannot inject markup. Anything not
// recognised stays exactly as the model wrote it.
import { h } from './dom.js';

const el = (tag, ...kids) => ({ tag, kids: kids.flat() });

// ---------- Maths ----------
const SYMBOLS = {
  times: '×', cdot: '·', div: '÷', pm: '±', approx: '≈', neq: '≠', ne: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥',
  equiv: '≡', sim: '~', to: '→', rightarrow: '→', Rightarrow: '⇒', implies: '⇒', therefore: '∴', infty: '∞', sum: '∑', prod: '∏',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ',
  ldots: '…', dots: '…', cdots: '…', circ: '°', degree: '°', quad: '  ', qquad: '    ', bmod: 'mod', ln: 'ln', log: 'log',
};
const WRAPPERS = new Set(['text', 'textbf', 'textit', 'mathrm', 'mathbf', 'mathit', 'operatorname', 'boxed']);
const IGNORED = new Set(['left', 'right', 'big', 'Big', 'bigl', 'bigr', 'Bigl', 'Bigr', 'displaystyle', 'limits']);

const flat = nodes => nodes.map(n => (typeof n === 'string' ? n : flat(n.kids))).join('');
const wrapIfLong = nodes => (/[\s+\-−×·÷/=]/.test(flat(nodes).trim()) ? ['(', ...nodes, ')'] : nodes);

function mathNodes(src) {
  let i = 0;
  const skipSpace = () => { while (/\s/.test(src[i] ?? '')) i++; };

  // One argument: a {group}, a \command, or a single character.
  function argument() {
    skipSpace();
    if (src[i] === '{') { i++; return sequence(true); }
    if (src[i] === '\\') return command();
    return i < src.length ? [src[i++]] : [];
  }

  function command() {
    i++; // the backslash
    const name = src.slice(i).match(/^[A-Za-z]+/)?.[0];
    if (!name) {
      const c = src[i++] ?? '\\';
      if (c === '\\') return ['\n'];
      if (',;: '.includes(c)) return [' '];
      if (c === '!') return [];
      return '%$#&{}_'.includes(c) ? [c] : [`\\${c}`];
    }
    i += name.length;
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const top = argument();
      const bottom = argument();
      return [...wrapIfLong(top), '/', ...wrapIfLong(bottom)];
    }
    if (name === 'sqrt') return ['√(', ...argument(), ')'];
    if (name === 'begin' || name === 'end') { argument(); return []; }
    if (WRAPPERS.has(name)) return argument();
    if (IGNORED.has(name)) return [];
    return [Object.hasOwn(SYMBOLS, name) ? SYMBOLS[name] : `\\${name}`];
  }

  function sequence(inGroup) {
    const out = [];
    while (i < src.length) {
      const c = src[i];
      if (c === '}' && inGroup) { i++; return out; }
      if (c === '\\') out.push(...command());
      else if (c === '{') { i++; out.push(...sequence(true)); }
      else if (c === '^' || c === '_') { i++; out.push(el(c === '^' ? 'sup' : 'sub', argument())); }
      else if (c === '&') i++;
      else { out.push(c); i++; }
    }
    return out;
  }
  return join(sequence(false));
}

// Merges neighbouring strings, so the tree stays small.
function join(nodes) {
  const out = [];
  for (const n of nodes) {
    if (typeof n === 'string' && typeof out.at(-1) === 'string') out[out.length - 1] += n;
    else out.push(typeof n === 'string' ? n : { tag: n.tag, kids: join(n.kids) });
  }
  return out;
}

// "$5 and $10" is money, "$P = 5$" and "$t$" are maths.
const looksLikeMath = s => /[\\^_=]/.test(s) || /^[A-Za-z]$/.test(s) || /^[\d.,]+$/.test(s);

// ---------- Text inside a line ----------
const INLINE = /`([^`\n]+)`|\$\$([^$\n]+)\$\$|\\\((.+?)\\\)|(?<![\\$\w])\$(?=[^\s$])([^$\n]*[^\s$\\])\$(?!\d)|\*\*(?=\S)(.+?)\*\*(?!\*)|(?<![*\w])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![*\w])/g;

function inline(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    const [all, code, display, paren, dollar, bold, italic] = m;
    if (dollar !== undefined && !looksLikeMath(dollar)) continue;
    out.push(text.slice(at, m.index));
    if (code !== undefined) out.push(el('code', code));
    else if (bold !== undefined) out.push(el('strong', inline(bold)));
    else if (italic !== undefined) out.push(el('em', inline(italic)));
    else out.push(el('span.math', mathNodes(display ?? paren ?? dollar)));
    at = m.index + all.length;
  }
  out.push(text.slice(at));
  return out.filter(n => n !== '');
}

// ---------- Blocks ----------
const cells = line => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
const isDivider = line => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line ?? '') && line.includes('|');

function blocks(text) {
  const lines = text.split('\n');
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) out.push(el('p', inline(para.join('\n'))));
    para = [];
  };
  // Collects lines up to the closing mark, or returns null when it never closes.
  const until = (from, closes) => {
    for (let j = from; j < lines.length; j++) if (closes(lines[j])) return j;
    return null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); continue; }

    if (t.startsWith('```')) {
      const end = until(i + 1, l => l.trim() === '```');
      if (end !== null) {
        flush();
        out.push(el('pre', lines.slice(i + 1, end).join('\n')));
        i = end;
        continue;
      }
    }

    const open = t.startsWith('$$') ? '$$' : t.startsWith('\\[') ? '\\[' : null;
    if (open) {
      const close = open === '$$' ? '$$' : '\\]';
      const oneLine = t.length > 4 && t.endsWith(close) && t.indexOf(close, 2) === t.length - 2;
      const end = oneLine ? i : t.indexOf(close, 2) === -1 ? until(i + 1, l => l.trim().endsWith(close)) : null;
      if (end !== null) {
        flush();
        const body = oneLine ? t : [t, ...lines.slice(i + 1, end + 1)].join('\n').trim();
        out.push(el('div.math', mathNodes(body.slice(2, -2).trim())));
        i = end;
        continue;
      }
    }

    const heading = t.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (heading) { flush(); out.push(el('div.rt-h', inline(heading[1]))); continue; }
    if (/^([-*_])(\s*\1){2,}$/.test(t)) { flush(); out.push(el('hr')); continue; }

    if (t.includes('|') && isDivider(lines[i + 1])) {
      flush();
      const head = cells(t);
      const rows = [];
      let j = i + 2;
      for (; j < lines.length && lines[j].includes('|') && lines[j].trim(); j++) rows.push(cells(lines[j]));
      out.push(el('div.rt-table', el('table',
        el('thead', el('tr', head.map(c => el('th', inline(c))))),
        el('tbody', rows.map(r => el('tr', r.map(c => el('td', inline(c)))))))));
      i = j - 1;
      continue;
    }

    const item = line.match(/^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/);
    if (item) {
      flush();
      const mark = /\d/.test(item[2]) ? item[2] : '•';
      out.push(el(item[1].length >= 2 ? 'div.rt-li.in' : 'div.rt-li', el('span.rt-mark', mark), el('div', inline(item[3]))));
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

export function formatAnswer(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  try {
    return blocks(src);
  } catch {
    return [el('p', src)]; // e.g. thousands of nested braces: show it as written
  }
}

const build = n => (typeof n === 'string' ? n : h(n.tag, null, n.kids.map(build)));
export const richText = text => h('div.rich', null, formatAnswer(text).map(build));
