import { extractText, getDocumentProxy } from 'unpdf';
import { rowText } from './chunk.js';

export class UnsupportedFile extends Error {}

const TEXT_TYPES = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'log']);
export const ACCEPTED = ['pdf', 'txt', 'md', 'csv', 'tsv', 'json', 'jsonl', 'html', 'htm'];

const ext = name => (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();

function htmlToText(html) {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(n)} `)
    .replace(/<\/(p|h[1-6])\s*>/gi, '\n\n')
    .replace(/<\/(div|li|tr|br)\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// ---------- tables and data ----------
// Each row becomes one line that names its columns, so that it makes sense on its own.
function csvRows(text, sep) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c === '\n' ? ' ' : c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === sep) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell); rows.push([]); cell = ''; } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(x => x.trim()));
}
function csvToText(text, sep) {
  const [first, ...rest] = csvRows(text, sep);
  if (!first) return '';
  const header = rest.length && first.every(c => !/^[\s\d.,%-]*$/.test(c)) ? first : null;
  return (header ? rest : [first, ...rest]).map(r => rowText(header, r)).join('\n');
}

// {"staff":[{"name":"Asha","leave":24}]} becomes "staff · name: Asha; leave: 24".
function jsonLines(value, path = '') {
  const at = path ? `${path} · ` : '';
  if (value === null || typeof value !== 'object') return [path ? `${path}: ${value}` : String(value)];
  if (Array.isArray(value)) {
    return value.every(v => v === null || typeof v !== 'object') ? [`${path ? `${path}: ` : ''}${value.join(', ')}`] : value.flatMap(v => jsonLines(v, path));
  }
  const simple = Object.entries(value).filter(([, v]) => v === null || typeof v !== 'object');
  const nested = Object.entries(value).filter(([, v]) => v !== null && typeof v === 'object');
  return [
    ...(simple.length ? [at + simple.map(([k, v]) => `${k}: ${v}`).join('; ')] : []),
    ...nested.flatMap(([k, v]) => jsonLines(v, at + k)),
  ];
}
function jsonToText(text, type) {
  try {
    return (type === 'jsonl' ? text.split('\n').filter(l => l.trim()).map(l => JSON.parse(l)) : [JSON.parse(text)])
      .flatMap(v => jsonLines(v)).map(l => l.replace(/\s+/g, ' ')).join('\n');
  } catch {
    return text; // not valid JSON: search it as plain text
  }
}

// Returns [{ page, text }] and `rows`: true if every line stands alone. PDFs keep one entry per page; other files are one page.
export async function extractPages(name, buffer) {
  const type = ext(name);
  if (type === 'pdf') {
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new UnsupportedFile('This file is not a valid PDF.');
    // Fonts are never compiled to code: the PDF is treated as untrusted input.
    const pdf = await getDocumentProxy(new Uint8Array(buffer), { isEvalSupported: false, useSystemFonts: false, disableFontFace: true });
    const { text } = await extractText(pdf, { mergePages: false });
    // pdf.js can emit placeholder circles (U+25CC) for Indic vowel signs; drop them.
    const pages = text.map((t, i) => ({ page: i + 1, text: t.normalize('NFC').replace(/\u25CC/g, '') })).filter(p => p.text.trim());
    if (!pages.length) throw new UnsupportedFile('No text found in this PDF. Scanned PDFs need OCR first.');
    return { kind: 'pdf', pages };
  }
  if (type === 'html' || type === 'htm') return { kind: 'html', pages: [{ page: null, text: htmlToText(buffer.toString('utf8')) }] };
  const plain = () => buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (type === 'csv' || type === 'tsv') return { kind: type, rows: true, pages: [{ page: null, text: csvToText(plain(), type === 'tsv' ? '\t' : ',') }] };
  if (type === 'json' || type === 'jsonl') return { kind: type, rows: true, pages: [{ page: null, text: jsonToText(plain(), type) }] };
  if (TEXT_TYPES.has(type)) return { kind: type === 'markdown' ? 'md' : type, pages: [{ page: null, text: plain() }] };
  throw new UnsupportedFile(`Unsupported file type ".${type || '?'}". Use PDF, TXT, MD, CSV, JSON or HTML.`);
}
