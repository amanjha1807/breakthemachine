// Builds the PDF guide: inlines every {{file:path}} from the real project, then
// prints the HTML to PDF with headless Edge or Chrome.
//   node docs/build-pdf.mjs <output.pdf>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const docs = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(docs, '..');
const out = path.resolve(process.argv[2] ?? path.join(root, 'BreakTheMachine_Final_Guide.pdf'));

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let html = fs.readFileSync(path.join(docs, 'guide.html'), 'utf8');
html = html.replace(/\{\{file:([^}]+)\}\}/g, (_, rel) => {
  const body = fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n').trimEnd();
  return `<div class="fname">btm/${rel}</div><pre><code>${esc(body)}</code></pre>`;
});
const built = path.join(docs, 'guide.built.html');
fs.writeFileSync(built, html);

const browsers = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const browser = browsers.find(b => fs.existsSync(b));
if (!browser) throw new Error('Edge or Chrome not found');
execFileSync(browser, [
  '--headless=new', '--disable-gpu', '--no-pdf-header-footer',
  `--print-to-pdf=${out}`, 'file:///' + built.replace(/\\/g, '/'),
], { stdio: 'inherit' });
console.log('Wrote', out);
