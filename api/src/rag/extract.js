import { extractText, getDocumentProxy } from 'unpdf';

export class UnsupportedFile extends Error {}

const TEXT_TYPES = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'log']);
export const ACCEPTED = ['pdf', 'txt', 'md', 'csv', 'tsv', 'json', 'jsonl', 'html', 'htm'];

const ext = name => (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();

function htmlToText(html) {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// Returns [{ page, text }]. PDFs keep one entry per page; other files are one page.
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
  if (TEXT_TYPES.has(type)) return { kind: type === 'markdown' ? 'md' : type, pages: [{ page: null, text: buffer.toString('utf8').replace(/^\uFEFF/, '') }] };
  throw new UnsupportedFile(`Unsupported file type ".${type || '?'}". Use PDF, TXT, MD, CSV, JSON or HTML.`);
}
