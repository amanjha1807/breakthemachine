import { t, ts } from '../i18n.js';
import { api, saveJson } from '../api.js';
import { h, icon, busy, toast, alertBox, empty, severityBadge, SEVERITY, statusBadge, when, bytes } from '../dom.js';
import { go, onLeave } from '../app.js';
import { binButton, deleteButton } from '../history.js';
import { takeCode } from '../codeHandoff.js';
import { detectLanguage, LANGUAGE_NAMES } from '../detectLanguage.js';
import { tsCode } from '../codeText.js';
import { languageLabel, renderLesson } from './codeLesson.js';

const SAMPLES = {
  [t('Beginner program')]: `marks = [72, 85, 90]

def average(marks):
    total = 0
    for i in range(1, len(marks)):
        total = total + marks[i]
    return total / len(marks)

name = input("Your name: ")
print(name + " scored " + average(marks))`,
  [t('Express API (AI-written)')]: `const express = require('express');
const app = express();
app.use(express.json());

app.get("/user/:id", async (req, res) => {
  const user = await User.findById(req.params.id);
  res.json(user);
});

app.post('/login', async (req, res) => {
  const user = await User.findOne(req.body);
  if (!user) return res.status(401).send('bad login');
  const token = Math.random().toString(36).slice(2);
  res.json({ token });
});

app.get('/search', async (req, res) => {
  const rows = await db.query("SELECT * FROM products WHERE name = '" + req.query.q + "'");
  res.send('<h1>Results for ' + req.query.q + '</h1>' + JSON.stringify(rows));
});`,
  [t('Flask app (AI-written)')]: `from flask import Flask, request, jsonify
import sqlite3, pickle

app = Flask(__name__)
SECRET_KEY = "flask-secret-123456"

@app.route('/invoice/<invoice_id>')
def invoice(invoice_id):
    cur = sqlite3.connect('shop.db').cursor()
    cur.execute(f"SELECT * FROM invoices WHERE id = {invoice_id}")
    return jsonify(cur.fetchall())

@app.route('/restore', methods=['POST'])
def restore():
    return jsonify(pickle.loads(request.data))

if __name__ == '__main__':
    app.run(debug=True)`,
  [t('Safe version')]: `import { Router } from 'express';
import { authenticate } from './auth.js';

const router = Router();
router.use(authenticate);

router.get('/notes/:id', async (req, res, next) => {
  try {
    const note = await Note.findOne({ _id: req.params.id, userId: req.userId }).select('title body');
    if (!note) return res.status(404).json({ error: 'Not found' });
    res.json(note);
  } catch (err) {
    next(err);
  }
});`,
};

const SOURCE = { rules: t('Rule scanner'), eslint: t('ESLint security'), ai: t('AI review'), agent: t('AI agent') };
const TOOL = {
  open: ['file', t('Open file')], outline: ['bars', t('Map the code')], scan: ['shield', t('Run scanners')], read: ['file', t('Read code')],
  search: ['search', t('Search')], trace: ['target', t('Trace user input')], report: ['bug', t('Report finding')],
  finish: ['check', t('Finish')], error: ['alert', t('Stopped')],
};
const FIX = {
  verified: ['good', t('Fix confirmed by a second scan')],
  review: ['warning', t('Please review this fix yourself')],
  not_verified: ['critical', t('The fix didn\'t solve it')],
  invalid: ['critical', t('Invalid patch')],
};
const SEV = ['critical', 'high', 'medium', 'low'];

// Same file rules as the server, so the list the user reviews is what gets audited.
const LANG = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript', py: 'python' };
const SKIP_DIRS = /(^|\/)(node_modules|\.git|dist|build|out|coverage|vendor|\.next|\.nuxt|\.venv|venv|env|__pycache__|site-packages|bower_components|\.cache|\.turbo|target)(\/|$)/i;
const SKIP_FILE = /(\.min\.(js|css)$|\.bundle\.js$|\.map$|\.d\.ts$)/i;
const langOf = p => LANG[p.split('.').pop().toLowerCase()] ?? null;
const skipWhy = (p, size) => SKIP_DIRS.test(p) ? t('Dependency or build folder') : SKIP_FILE.test(p) ? t('Generated or minified') : !langOf(p) ? null : size > 200_000 ? t('Larger than 200 KB') : '';
const LIMIT = { files: 150, chars: 1_500_000 };

export async function codePage({ el, params, meta }) {
  const [id] = params;
  el.append(h('div.page-head',
    h('div', h('h1', t('Code security audit')),
      h('p.sub', t('Paste code in any language. You see what is wrong, learn the concept behind each mistake from zero, and get the improved code. For a whole project, the AI agent finds the security holes. Your code is never run.'))),
    h('div.actions', id ? h('a.btn.secondary', { href: '#/code' }, icon('play'), t('New audit')) : null,
      id ? deleteButton(`/code/audits/${id}`, t('Code security audit'), () => go('/code')) : null)));

  if (id) {
    const col = h('div.stack');
    el.append(col);
    await follow(col, id);
    return;
  }
  const layout = h('div.split');
  const mainCol = h('div.stack');
  layout.append(mainCol, h('div.stack', historyCard()));
  el.append(layout);
  mainCol.append(auditForm(meta));
}

function auditForm(meta) {
  let source = 'paste';
  let project = null; // { files: [{path, content, language, size, on}], source }
  const agentReady = Boolean(meta?.judge.configured);
  let mode = agentReady ? 'teach' : 'static';

  // ---- Paste
  const code = h('textarea.code-input', { id: 'code', spellcheck: false, maxlength: 20000, placeholder: t('// Paste code here'), wrap: 'off', 'aria-label': t('Code') });
  const gutter = h('div.gutter', '1');
  const found = h('div.row.found-lang.mt-s.small.muted', { role: 'status' });
  const sync = () => {
    const n = code.value.split('\n').length;
    gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
    gutter.scrollTop = code.scrollTop;
    const id = code.value.trim().length < 10 ? null : detectLanguage(code.value);
    found.replaceChildren(icon('code'), h('span', id ? t`Language found: ${LANGUAGE_NAMES[id]}` : t('We find the language on our own. Just paste your code.')));
  };
  // Code that the AI guide sends here from its chat.
  const receive = () => {
    const given = takeCode();
    if (given) {
      code.value = given;
      if (source !== 'paste') tabs.firstChild.click();
    }
    sync();
  };
  receive();
  window.addEventListener('btm:code', receive);
  onLeave(() => window.removeEventListener('btm:code', receive));
  code.addEventListener('input', sync);
  code.addEventListener('scroll', () => { gutter.scrollTop = code.scrollTop; });
  code.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end'); sync(); }
  });
  const pastePanel = h('div',
    h('div.editor', gutter, code), found,
    h('div.row.mt-s', h('span.small.muted', t('Try an example:')), Object.entries(SAMPLES).map(([label, src]) =>
      h('button.chip-btn', { type: 'button', onclick: () => { code.value = src; sync(); } }, label))));

  // ---- Upload files / folder
  const listBox = h('div');
  const pickFiles = h('input', { type: 'file', multiple: true, accept: '.js,.mjs,.cjs,.jsx,.ts,.tsx,.mts,.cts,.py', hidden: true });
  const pickFolder = h('input', { type: 'file', multiple: true, webkitdirectory: '', hidden: true });
  const drop = (folder) => {
    const z = h('div.dropzone', { tabindex: 0, role: 'button' },
      h('div.ico', icon(folder ? 'folder' : 'upload')),
      h('b', folder ? t('Choose a project folder') : t('Drop files here or click to browse')),
      h('div.small.muted.mt-s', folder ? t('We skip node_modules, build output and minified files.') : t('JavaScript, TypeScript and Python · up to 150 files · 200 KB per file')),
      h('div.small.muted', t('You can drop a whole folder here too.')));
    z.addEventListener('click', () => (folder ? pickFolder : pickFiles).click());
    z.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (folder ? pickFolder : pickFiles).click(); } });
    z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('over'); });
    z.addEventListener('dragleave', () => z.classList.remove('over'));
    z.addEventListener('drop', async e => {
      e.preventDefault();
      z.classList.remove('over');
      const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
      const files = entries.length ? await readEntries(entries) : [...e.dataTransfer.files].map(f => ({ file: f, path: f.name }));
      await loadLocal(files, { kind: folder ? 'folder' : 'upload' });
    });
    return z;
  };
  pickFiles.addEventListener('change', () => loadLocal([...pickFiles.files].map(f => ({ file: f, path: f.name })), { kind: 'upload' }));
  pickFolder.addEventListener('change', () => {
    const all = [...pickFolder.files];
    const root = all[0]?.webkitRelativePath.split('/')[0];
    loadLocal(all.map(f => ({ file: f, path: f.webkitRelativePath.split('/').slice(1).join('/') || f.name })), { kind: 'folder', name: root });
  });

  async function loadLocal(items, src) {
    let skippedDeps = 0;
    const kept = [];
    for (const { file, path } of items) {
      const why = skipWhy(path, file.size);
      if (why === null) continue; // not source code: ignore silently
      if (why) { skippedDeps++; continue; }
      kept.push({ file, path });
    }
    if (!kept.length) {
      toast(skippedDeps ? t('Only dependency or generated files were found.') : t('No JavaScript, TypeScript or Python files found.'), 'error');
      return;
    }
    const files = await Promise.all(kept.map(async ({ file, path }) => ({ path, content: await file.text(), language: langOf(path), size: file.size, on: true })));
    files.sort((a, b) => a.path.localeCompare(b.path));
    setProject({ files, source: { ...src, name: src.name ?? (files.length === 1 ? files[0].path : t`${files.length} files`) }, skipped: skippedDeps });
  }

  // ---- GitHub
  const repoUrl = h('input', { type: 'url', id: 'repo', placeholder: 'https://github.com/owner/repository', autocomplete: 'off' });
  const branch = h('input', { type: 'text', id: 'branch', placeholder: t('Default branch') });
  const importBtn = h('button.btn.secondary', { type: 'button' }, icon('github'), t('Import repository'));
  importBtn.addEventListener('click', async () => {
    if (!repoUrl.value.trim()) return toast(t('Paste a GitHub repository link first.'), 'error');
    busy(importBtn, true, t('Importing…'));
    try {
      const r = await api('/code/github', { method: 'POST', body: { url: repoUrl.value.trim(), ...(branch.value.trim() ? { branch: branch.value.trim() } : {}) } });
      if (!r.files.length) throw new Error(t('No JavaScript, TypeScript or Python files were found in this repository.'));
      setProject({ files: r.files.map(f => ({ ...f, size: f.content.length, on: true })), source: r.source, skipped: Object.values(r.skipped).reduce((a, b) => a + b, 0), failed: r.failed });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy(importBtn, false);
    }
  });
  const githubPanel = h('div',
    h('div.form-row', { style: { gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 1fr)' } },
      h('label.field', { for: 'repo' }, t('Repository'), h('span.hint', t('A public repo, or a folder link like …/tree/main/src')), repoUrl),
      h('label.field', { for: 'branch' }, t('Branch or tag'), h('span.hint', t('Optional')), branch)),
    h('div.row.mt', importBtn, h('span.small.muted', t('We read the files from one fixed commit, so you can repeat the audit later.'))));

  function setProject(p) {
    project = p;
    renderList();
  }
  function renderList() {
    if (!project) return listBox.replaceChildren();
    const on = project.files.filter(f => f.on);
    const chars = on.reduce((s, f) => s + f.content.length, 0);
    const over = on.length > LIMIT.files || chars > LIMIT.chars;
    const src = project.source;
    listBox.replaceChildren(h('div.stack.mt', { style: { gap: '10px' } },
      src.kind === 'github'
        ? h('div.repo-card', icon('github'), h('div', h('b', src.repo), h('div.tiny.muted', t`${src.ref} · commit ${src.commit.slice(0, 7)}${src.folder ? t` · folder ${src.folder}` : ''}`)),
            h('a.btn.ghost.sm', { href: src.url, target: '_blank', rel: 'noopener noreferrer', style: { marginLeft: 'auto' } }, t('View on GitHub')))
        : null,
      h('div.row', h('b.small', t`${on.length} of ${project.files.length} files selected`), h('span.small.muted', `${bytes(chars)}`),
        project.skipped ? h('span.badge', t`${project.skipped} dependency/build files skipped`) : null,
        project.failed ? h('span.badge.warning', t`${project.failed} files could not be downloaded`) : null,
        h('span', { style: { marginLeft: 'auto' } },
          h('button.btn.ghost.sm', { type: 'button', onclick: () => { project.files.forEach(f => { f.on = true; }); renderList(); } }, t('Select all')),
          h('button.btn.ghost.sm', { type: 'button', onclick: () => { project = null; renderList(); } }, t('Clear')))),
      over ? alertBox('warning', t('Too large'), t`Select at most ${LIMIT.files} files and 1.5 million characters.`) : null,
      h('div.file-list', project.files.map(f => {
        const cb = h('input', { type: 'checkbox', checked: f.on, 'aria-label': t`Include ${f.path}` });
        cb.addEventListener('change', () => { f.on = cb.checked; renderList(); });
        return h(`label.frow${f.on ? '' : '.off'}`, cb, h('span.path', { title: f.path }, f.path), h('span.tiny.muted', languageLabel(f.language)), h('span.tiny.muted.num', bytes(f.size)));
      }))));
  }

  // ---- Source tabs
  const panels = { paste: pastePanel, upload: h('div', drop(false), pickFiles), folder: h('div', drop(true), pickFolder), github: githubPanel };
  const tabs = h('div.source-tabs', { role: 'tablist', 'aria-label': t('Code source') });
  [['paste', 'code', t('Paste code')], ['upload', 'file', t('Upload files')], ['folder', 'folder', t('Upload folder')], ['github', 'github', t('GitHub repository')]].forEach(([k, ico, label]) => {
    const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === source) }, icon(ico), label);
    b.addEventListener('click', () => {
      if (source === k) return;
      source = k;
      tabs.querySelectorAll('button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
      if (k === 'paste' || project?.source.kind !== (k === 'upload' ? 'upload' : k)) project = null;
      panelBox.replaceChildren(panels[k]);
      showModes();
      renderList();
    });
    tabs.append(b);
  });
  const panelBox = h('div.mt', pastePanel);

  // ---- Mode
  const START = { teach: t('Check my code and teach me'), agent: t('Start agent audit'), static: t('Run static scan') };
  const modeCard = (value, ico, title, text) => {
    const b = h('button.mode-card', { type: 'button', 'aria-pressed': String(mode === value), disabled: value !== 'static' && !agentReady },
      h('div.mode-ico', icon(ico)), h('div', h('b', title), h('div.small.muted', text)));
    b.addEventListener('click', () => {
      mode = value;
      modes.querySelectorAll('.mode-card').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      submit.lastChild.textContent = START[mode];
    });
    return b;
  };
  const modes = h('div');
  // A lesson is about one piece of code, so only pasted code has that choice.
  function showModes() {
    const lesson = source === 'paste';
    if (agentReady && (lesson || mode === 'teach')) mode = lesson ? 'teach' : 'agent';
    submit.lastChild.textContent = START[mode];
    modes.replaceChildren(h(`div.grid.${lesson ? 'g3' : 'g2'}`,
      lesson ? modeCard('teach', 'help', t('Code teacher'), agentReady ? t('Explains every mistake from zero and gives you the improved code. Works with any language.') : t('Needs the judge model. See Settings.')) : null,
      ...projectModes()));
  }
  const projectModes = () => [
    modeCard('agent', 'sparkle', t('AI security agent'), agentReady ? t('Digs into the riskiest files step by step, shows proof and writes fixes it has checked.') : t('Needs the judge model. See Settings.')),
    modeCard('static', 'shield', t('Static scan'), t('Runs our rules and ESLint on every file. Quick, and no AI model needed.'))];
  const submit = h('button.btn', { type: 'submit' }, icon('play'), START[mode]);
  showModes();

  const form = h('form.card',
    h('div.card-head', h('h2', t('New audit')), h('span.sub', t('Where is your code?'))),
    h('div.card-body', tabs, panelBox, listBox,
      h('div.field.mt', h('b', t('Audit mode')), h('div.mt-s', modes)),
      h('div.row.mt', submit, h('span.small.muted', t('We keep your code only for this audit and delete it after 7 days.')))));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    let body;
    if (source === 'paste') {
      if (code.value.trim().length < 10) return toast(t('Paste some code first.'), 'error');
      body = { code: code.value, mode };
    } else {
      const on = project?.files.filter(f => f.on) ?? [];
      if (!on.length) return toast(source === 'github' ? t('Import a repository first.') : t('Choose some files first.'), 'error');
      const { kind, name, repo, url, ref, commit, folder } = project.source;
      body = { files: on.map(f => ({ path: f.path, content: f.content })), source: Object.fromEntries(Object.entries({ kind, name, repo, url, ref, commit, folder }).filter(([, v]) => v !== undefined)), mode };
    }
    busy(submit, true, mode === 'agent' ? t('Starting agent…') : mode === 'teach' ? t('Reading your code…') : t('Scanning…'));
    try {
      const r = await api('/code/audits', { method: 'POST', body });
      if (r.skipped?.length) toast(t`${r.skipped.length} file${r.skipped.length === 1 ? ' was' : 's were'} skipped.`);
      go(`/code/${r.id}`);
    } catch (err) {
      toast(err.message, 'error');
      busy(submit, false);
    }
  });
  return form;
}

// Reads dropped folders recursively (Chrome, Edge, Firefox, Safari).
async function readEntries(entries, prefix = '') {
  const out = [];
  for (const entry of entries) {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, path: `${prefix}${entry.name}` });
    } else if (entry.isDirectory && !SKIP_DIRS.test(`${prefix}${entry.name}/`)) {
      const reader = entry.createReader();
      let batch;
      const kids = [];
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        kids.push(...batch);
      } while (batch.length);
      out.push(...await readEntries(kids, `${prefix}${entry.name}/`));
    }
    if (out.length > 2000) break;
  }
  return out;
}

// An older lesson keeps the language it was written in. This writes it again.
async function explainAgain(code, button) {
  busy(button, true, t('Reading your code…'));
  try {
    const { id } = await api('/code/audits', { method: 'POST', body: { code, mode: 'teach' } });
    go(`/code/${id}`);
  } catch (err) {
    toast(err.message, 'error');
    busy(button, false);
  }
}

// Polls an audit; while it runs, the agent's steps appear live.
async function follow(col, id) {
  const list = h('ol.trace');
  const live = h('div.card',
    h('div.card-head', h('span.pulse'), h('h2', t('Audit in progress')), h('span.sub', t('Watch each step live'))),
    h('div.card-body', list));
  let shown = false;
  let stopped = false;
  onLeave(() => { stopped = true; });
  for (;;) {
    let a;
    try {
      a = await api(`/code/audits/${id}`);
    } catch (err) {
      col.replaceChildren(alertBox('critical', t('Could not load this audit'), err.message));
      return;
    }
    if (stopped) return;
    const status = a.status ?? 'completed';
    if (status === 'completed') return col.replaceChildren(a.mode === 'teach' ? renderLesson(a, explainAgain) : renderReport(a));
    if (status === 'failed') return col.replaceChildren(alertBox('critical', t('The audit failed'), ts(a.error) ?? t('Unknown error')), a.trace?.length ? traceCard(a.trace, true) : null);
    if (!shown) { col.replaceChildren(live); shown = true; }
    list.replaceChildren(...traceItems(a.trace ?? []), h('li.step-item.running', h('span.step-ico', h('span.spinner')),
      h('div', h('b', status === 'queued' ? t('Waiting to start…') : a.mode === 'agent' ? t('Agent is working…') : a.mode === 'teach' ? t('Reading your code and writing your lesson. This can take a minute…') : t`Scanning ${a.files?.length ?? 1} file${a.files?.length === 1 ? '' : 's'}…`))));
    await new Promise(r => setTimeout(r, 900));
    if (stopped) return;
  }
}

function traceItems(trace) {
  return trace.map(s => {
    const [ico, label] = TOOL[s.tool] ?? ['info', s.tool];
    return h(`li.step-item${s.ok === false ? '.bad' : ''}${s.tool === 'report' && s.ok !== false ? '.found' : ''}${s.tool === 'open' ? '.open' : ''}`,
      h('span.step-ico', icon(ico)),
      h('div', { style: { minWidth: 0 } },
        h('div.row', { style: { gap: '8px' } }, h('b', s.tool === 'open' ? s.file : label), s.tool !== 'open' ? h('code.tool', s.tool) : null,
          s.file && s.tool !== 'open' ? h('span.tiny.muted.mono', s.file) : null,
          h('span.tiny.muted', `#${s.n}${s.ms ? ` · ${(s.ms / 1000).toFixed(1)} s` : ''}`)),
        s.thought ? h('div.small.muted', tsCode(s.thought)) : null,
        s.result ? h('div.step-result', tsCode(s.result)) : null));
  });
}

const traceCard = (trace, open = false) => h('details.card', open ? { open: true } : {},
  h('summary.card-head', h('h2', t('What the agent did')), h('span.sub', t`${trace.length} steps · every tool call and what it returned`), h('span.right.small.muted', t('Show'))),
  h('div.card-body', h('ol.trace', traceItems(trace))));

function historyCard() {
  const list = h('div', h('div.card-body', h('div.skeleton')));
  const load = () => api('/code/audits').then(({ items }) => {
    list.replaceChildren(items.length
      ? h('div.table-wrap', h('table', h('tbody', items.slice(0, 14).map(a => h('tr.clickable', { onclick: () => go(`/code/${a._id}`) },
          h('td', h('div.row', { style: { gap: '8px', flexWrap: 'nowrap' } },
            a.risk?.before ? h(`span.grade.sm.g-${a.risk.before.grade}`, a.risk.before.grade) : h('span.grade.sm', { style: { background: 'var(--surface-3)', color: 'var(--text-3)' } }, '–'),
            h('div', { style: { minWidth: 0 } }, h('div.small', { style: { fontWeight: 550, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '170px' } }, sourceLabel(a.source, a.language)),
              h('div.tiny.muted', `${a.mode === 'agent' ? t('Agent') : a.mode === 'teach' ? t('Lesson') : t('Static')} · ${when(a.createdAt)}`)))),
          h('td.small.num', (a.status ?? 'completed') !== 'completed' ? statusBadge(a.status)
            : a.summary?.blocking ? h('span.fail', t`${a.summary.blocking} blocking`) : a.summary?.total ? t`${a.summary.total} minor` : h('span.pass', t('Clean'))),
          h('td.bin-cell', binButton(`/code/audits/${a._id}`, sourceLabel(a.source, a.language), load)))))))
      : h('div.card-body', empty('code', t('No audits yet'), t('Your audits appear here.'))));
  }).catch(() => list.replaceChildren(h('div.card-body.muted.small', t('Could not load history.'))));
  load();
  return h('div.card', h('div.card-head', h('h2', t('Recent audits'))), list);
}

function sourceLabel(src, language) {
  if (!src || src.kind === 'paste') return t`${languageLabel(language)} snippet`;
  if (src.kind === 'github') return src.repo + (src.folder ? `/${src.folder}` : '');
  return src.name ?? t`${src.fileCount} files`;
}

const gradeBox = (risk, label) => h('div.grade-box',
  h(`div.grade.g-${risk.grade}`, risk.grade),
  h('div', h('div.tiny.muted', label), h('div', h('b', `${risk.score}`), h('span.muted.small', ' / 100 risk'))));

function diffView(lines, patch) {
  const old = lines.slice(patch.start - 1, patch.end);
  const neu = patch.replacement.replace(/\r\n?/g, '\n').split('\n');
  return h('pre.diff',
    old.map((l, i) => h('div.del', h('span.ln', String(patch.start + i)), h('span.sign', '−'), l)),
    neu.map(l => h('div.add', h('span.ln', ''), h('span.sign', '+'), l)));
}

function renderReport(r) {
  const files = r.files?.length ? r.files : [{ path: 'snippet', language: r.language, code: r.code ?? '' }];
  const linesOf = Object.fromEntries(files.map(f => [f.path, String(f.code).replace(/\r\n?/g, '\n').split('\n')]));
  const single = files.length === 1;
  const fileOf = f => f.file ?? files[0].path;
  const s = r.summary;
  const ag = r.agent;
  const src = r.source;

  const title = src?.kind === 'github'
    ? h('div.row', { style: { gap: '8px' } }, icon('github'), h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, h('b', src.repo)), h('span.badge.outline.mono', `${src.ref} @ ${String(src.commit).slice(0, 7)}`), src.folder ? h('span.badge', src.folder) : null)
    : h('b', sourceLabel(src, r.language));
  const tile = (sev, label) => h('div.card.stat', h('div.label', severityBadge(sev)), h('div.value', s.bySeverity[sev]), h('div.foot', label));

  const head = h('div.card',
    h('div.card-head', title, h('span.badge.outline', r.mode === 'agent' ? t('AI security agent') : t('Static scan')),
      h('span.badge.outline', t`${files.length} file${files.length === 1 ? '' : 's'}`),
      s.blocking ? h('span.badge.critical', icon('alert'), t`${s.blocking} blocking`) : s.total ? h('span.badge.warning', t('Only minor issues')) : h('span.badge.good', icon('check'), t('No issues found')),
      h('div.right',
        r.patchDiff ? h('button.btn.secondary.sm.no-print', { onclick: () => downloadText(r.patchDiff, `btm-fixes-${r._id}.patch`) }, icon('download'), '.patch') : null,
        h('button.btn.secondary.sm.no-print', { onclick: () => window.print() }, icon('printer'), 'PDF'),
        h('button.btn.secondary.sm.no-print', { onclick: () => saveJson({ ...r, files: undefined, code: undefined }, `code-audit-${r._id ?? 'report'}.json`) }, icon('download'), 'JSON'))),
    h('div.card-body',
      h('div.risk-row',
        r.risk?.before ? gradeBox(r.risk.before, t('Security grade')) : null,
        r.risk?.after ? h('div.risk-arrow', icon('arrow')) : null,
        r.risk?.after ? gradeBox(r.risk.after, t('After verified fixes')) : null,
        h('div.agent-facts',
          ag ? fact(t('Model'), ag.model ?? '–') : fact(t('Scanners'), [t('Rules'), r.scanners?.eslint ? 'ESLint' : null].filter(Boolean).join(' + ')),
          fact(t('Files scanned'), String(files.length)),
          ag ? fact(t('Agent steps'), String(r.trace?.length ?? '–')) : null,
          ag ? fact(t('Findings'), t`${ag.reported} kept · ${ag.rejected} rejected`) : fact(t('Findings'), String(s.total)),
          ag ? fact(t('Fixes verified'), t`${ag.fixes.verified} of ${ag.fixes.proposed}`) : null,
          fact(t('Duration'), `${(((ag?.durationMs ?? r.durationMs) || 0) / 1000).toFixed(1)} s`))),
      ag?.summary ? h('div.mt', alertBox('info', t('Agent summary'), h('div.pre-wrap', ag.summary))) : null,
      r.parseErrors?.length ? h('p.small.muted.mt-s', t`ESLint could not parse ${r.parseErrors.length} file${r.parseErrors.length === 1 ? '' : 's'}; rule checks still ran.`) : r.parseError ? h('p.small.muted.mt-s', t`ESLint could not parse the code (${r.parseError}). Rule checks still ran.`) : null));

  // Findings, filterable by file and severity.
  let fileSel = null;
  let sevSel = null;
  const listBox = h('div.stack', { style: { gap: '10px' } });
  const stats = r.fileStats ?? files.map(f => ({ path: f.path, summary: { total: r.findings.length, bySeverity: s.bySeverity } }));
  const fileNav = h('div.card.file-nav');
  const navBtn = (path, label, sum) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(fileSel === path) },
      h('span.path', { title: label }, label),
      h('span.sev-dots', sum.bySeverity.critical ? h('i.c', sum.bySeverity.critical) : null, sum.bySeverity.high ? h('i.h', sum.bySeverity.high) : null, sum.bySeverity.medium ? h('i.m', sum.bySeverity.medium) : null,
        !sum.bySeverity.critical && !sum.bySeverity.high && !sum.bySeverity.medium ? h('span.tiny.muted', sum.total || '✓') : null));
    b.addEventListener('click', () => { fileSel = path; renderNav(); renderList(); });
    return b;
  };
  const renderNav = () => fileNav.replaceChildren(
    h('div.card-head', { style: { minHeight: '42px', padding: '8px 12px' } }, h('h2', t('Files')), h('span.sub', String(files.length))),
    navBtn(null, t('All files'), s),
    ...[...stats].sort((a, b) => b.risk?.score - a.risk?.score || a.path.localeCompare(b.path)).map(st => navBtn(st.path, st.path, st.summary)));
  const sevSeg = h('div.seg', { role: 'group', 'aria-label': t('Severity') }, [null, ...SEV].map(v => {
    const b = h('button', { type: 'button', 'aria-pressed': String(v === sevSel) }, v ? `${SEVERITY[v].label} ${s.bySeverity[v]}` : t`All ${s.total}`);
    b.addEventListener('click', () => { sevSel = v; sevSeg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); renderList(); });
    return b;
  }));
  function renderList() {
    const shown = r.findings.filter(f => (!fileSel || fileOf(f) === fileSel) && (!sevSel || f.severity === sevSel));
    listBox.replaceChildren(
      h('div.row', h('h2', t('Findings')), h('span.muted.small', t`${shown.length} shown`), h('span', { style: { marginLeft: 'auto' } }, sevSeg)),
      ...(shown.length ? shown.map(f => findingCard(f, linesOf[fileOf(f)] ?? [], single ? null : fileOf(f)))
        : [h('div.card.card-pad', empty('shieldCheck', r.findings.length ? t('Nothing matches this filter') : t('No security issues found'), r.findings.length ? '' : t('A clean scan doesn\'t mean the code is safe. Check the login and business logic yourself too.')))]));
  }
  renderNav();
  renderList();

  const patched = r.patchedFiles?.length
    ? h('div.card',
        h('div.card-head', h('h2', t('Patched files')), h('span.sub', r.patchedSummary ? t`Re-scan after fixes: ${r.patchedSummary.blocking} blocking · ${r.patchedSummary.total} total` : ''),
          h('div.right', r.patchDiff ? h('button.btn.sm', { onclick: () => downloadText(r.patchDiff, `btm-fixes-${r._id}.patch`) }, icon('download'), t('Download .patch')) : null)),
        h('div.card-body.stack',
          r.patchDiff ? h('p.small.muted', t('Apply all the fixes to your repo with '), h('code', 'git apply btm-fixes.patch'), '.') : null,
          r.patchedFiles.map(p => h('details', h('summary', h('span.file-tag', p.path)),
            h('div.row.mt-s', h('button.btn.secondary.sm', { onclick: async () => { await navigator.clipboard.writeText(p.code); toast(t('Copied.')); } }, t('Copy')),
              h('button.btn.secondary.sm', { onclick: () => downloadText(p.code, p.path.split('/').pop()) }, icon('download'), t('Download'))),
            h('pre.code-block.mt-s', p.code)))))
    : r.patchedCode
      ? h('div.card', h('div.card-head', h('h2', t('Patched file')), h('div.right', h('button.btn.sm', { onclick: () => downloadText(r.patchedCode, 'patched.txt') }, icon('download'), t('Download')))), h('div.card-body', h('pre.code-block', r.patchedCode)))
      : null;

  const tiles = h('div.grid.g4', tile('critical', t('An attacker could use this now')), tile('high', t('Serious risk')), tile('medium', t('Worth fixing')), tile('low', t('Nice to fix')));
  const body = single ? listBox : h('div.audit-layout', fileNav, listBox);
  return h('div.stack', head, tiles, body, patched, r.trace?.length ? traceCard(r.trace) : null);
}

function findingCard(f, lines, file) {
  const fx = f.fixCheck ? FIX[f.fixCheck.status] : null;
  return h('div.finding',
    h('div.finding-head', severityBadge(f.severity), h('span.finding-title', tsCode(f.title)),
      f.cwe ? h('a.badge.outline', { href: `https://cwe.mitre.org/data/definitions/${f.cwe.replace('CWE-', '')}.html`, target: '_blank', rel: 'noopener noreferrer' }, f.cwe) : null,
      file ? h('span.file-tag', `${file}:${f.line}`) : h('span.small.muted', t`Line ${f.line}`),
      h('span.row', { style: { marginLeft: 'auto', gap: '6px' } },
        [f.source, ...(f.alsoFoundBy ?? [])].map(x => h(`span.badge${x === 'agent' ? '.info' : '.outline'}`, SOURCE[x] ?? x)))),
    h('div.finding-body',
      h('pre', [-2, -1, 0, 1, 2].map(o => lines[f.line - 1 + o] === undefined ? null
        : h(`div${o === 0 ? '.hl' : ''}`, h('span.ln', String(f.line + o)), lines[f.line - 1 + o]))),
      f.why ? h('p', h('b', t('Why it matters: ')), tsCode(f.why)) : null,
      f.exploit ? h('p.mt-s', h('b', t('How it could be attacked: ')), tsCode(f.exploit)) : null,
      f.fix && !f.patch ? h('p.mt-s', h('b', t('How to fix it: ')), tsCode(f.fix)) : null,
      f.patch ? h('div.mt', h('div.row', { style: { gap: '8px', marginBottom: '6px' } }, h('b.small', t('Proposed patch')), fx ? h(`span.badge.${fx[0]}`, icon(fx[0] === 'good' ? 'check' : 'alert'), fx[1]) : null),
        diffView(lines, f.patch), f.fixCheck?.note ? h('p.tiny.muted', tsCode(f.fixCheck.note)) : null) : null));
}

const fact = (k, v) => h('div.fact', h('div.tiny.muted', k), h('div.small', h('b', v)));

function downloadText(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
