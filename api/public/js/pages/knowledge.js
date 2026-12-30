import { locale, t } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, toast, busy, alertBox, empty, when, bytes } from '../dom.js';

const ACCEPT = '.pdf,.txt,.md,.csv,.tsv,.json,.jsonl,.html,.htm';
const MAX = 10 * 1024 * 1024;

const toBase64 = file => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
  r.onerror = () => reject(new Error(t('Could not read the file.')));
  r.readAsDataURL(file);
});

export async function knowledgePage({ el }) {
  el.append(h('div.page-head',
    h('div', h('h1', t('Knowledge base')),
      h('p.sub', t('Your own trusted documents. The hallucination check searches them when Wikipedia has no answer or cannot be reached, and cites the exact file and page.')))));

  const list = h('div.card-body', h('div.skeleton'));
  const counts = h('span.sub');
  const docsCard = h('div.card', h('div.card-head', h('h2', t('Documents')), counts), list);

  async function refresh() {
    const { items } = await api('/knowledge');
    const passages = items.reduce((s, d) => s + (d.passages ?? 0), 0);
    counts.textContent = t`${items.length} file${items.length === 1 ? '' : 's'} · ${passages.toLocaleString(locale)} searchable passages`;
    list.className = items.length ? '' : 'card-body';
    list.replaceChildren(items.length
      ? h('div.table-wrap', h('table',
          h('thead', h('tr', h('th', t('Name')), h('th', t('Type')), h('th.num', t('Pages')), h('th.num', t('Passages')), h('th.num', t('Size')), h('th', t('Added')), h('th', ''))),
          h('tbody', items.map(d => h('tr',
            h('td', h('div.row', { style: { gap: '8px', flexWrap: 'nowrap' } }, icon('file'), h('b', d.name))),
            h('td', h('span.badge.outline', d.kind.toUpperCase())),
            h('td.num', d.pages), h('td.num', d.passages), h('td.num', bytes(d.bytes)),
            h('td.small.muted', when(d.createdAt)),
            h('td.num', h('button.btn.ghost.sm', {
              'aria-label': t`Delete ${d.name}`,
              onclick: async () => {
                if (!confirm(t`Remove "${d.name}" from your knowledge base?`)) return;
                await api(`/knowledge/${d._id}`, { method: 'DELETE' });
                toast(t('Document removed.'));
                refresh();
              },
            }, icon('trash'))))))))
      : empty('database', t('No documents yet'), t('Upload a PDF or text file, or paste text, to start.')));
  }

  // Upload: drop zone or file picker, several files at once.
  const input = h('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
  const status = h('div.stack', { style: { gap: '8px' } });
  const drop = h('label.dropzone', { tabindex: '0' },
    h('div.ico', icon('upload')),
    h('b', t('Drop files here or click to choose')),
    h('span.small.muted', t('PDF, TXT, Markdown, CSV, JSON or HTML · up to 10 MB each')),
    h('span.tiny.muted', t('For Hindi documents, TXT or pasted text gives the cleanest results.')),
    input);
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', e => { e.preventDefault(); upload([...e.dataTransfer.files]); });
  input.addEventListener('change', () => { upload([...input.files]); input.value = ''; });

  async function upload(files) {
    for (const file of files) {
      const row = h('div.upload-row', h('span.spinner'), h('span', file.name), h('span.small.muted', bytes(file.size)));
      status.prepend(row);
      try {
        if (file.size > MAX) throw new Error(t('Larger than 10 MB.'));
        const r = await api('/knowledge', { method: 'POST', body: { name: file.name, contentBase64: await toBase64(file) } });
        row.replaceChildren(h('span.badge.good', icon('check'), t('Added')), h('span', file.name), h('span.small.muted', t`${r.pages} page${r.pages === 1 ? '' : 's'} · ${r.passages} passages`));
      } catch (err) {
        row.replaceChildren(h('span.badge.critical', icon('x'), t('Failed')), h('span', file.name), h('span.small.muted', err.message));
      }
    }
    refresh();
  }

  // Paste text as a document.
  const title = h('input', { type: 'text', id: 'kb-title', maxlength: 200, placeholder: t('e.g. Company leave policy 2026') });
  const body = h('textarea', { id: 'kb-text', rows: 6, maxlength: 500000, placeholder: t('Paste reference text…') });
  const save = h('button.btn.secondary', { type: 'submit' }, icon('file'), t('Save as document'));
  const pasteForm = h('form.stack', { style: { gap: '12px' } },
    h('label.field', { for: 'kb-title' }, t('Title'), title),
    h('label.field', { for: 'kb-text' }, t('Text'), body),
    h('div', save));
  pasteForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (!title.value.trim() || body.value.trim().length < 20) return toast(t('Add a title and at least 20 characters of text.'), 'error');
    busy(save, true, t('Saving…'));
    try {
      await api('/knowledge', { method: 'POST', body: { name: title.value.trim(), text: body.value } });
      toast(t('Document saved.'));
      title.value = ''; body.value = '';
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy(save, false);
    }
  });

  // Try the retriever: shows exactly which passages would be given to the judge.
  const q = h('input', { type: 'text', id: 'kb-q', placeholder: t('Type a claim, e.g. "Employees get 24 days of paid leave"') });
  const results = h('div.stack', { style: { gap: '10px' } });
  const searchBtn = h('button.btn', { type: 'submit' }, icon('search'), t('Search'));
  const searchForm = h('form', h('div.search-row', q, searchBtn));
  searchForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (q.value.trim().length < 2) return;
    busy(searchBtn, true, t('Searching…'));
    try {
      const r = await api('/knowledge/search', { method: 'POST', body: { q: q.value } });
      results.replaceChildren(...(r.results.length
        ? r.results.map((p, i) => h('div.source',
            h('div.row', { style: { justifyContent: 'space-between' } },
              h('span.row', { style: { gap: '6px' } }, icon('file'), h('b', p.title)),
              h('span.badge.outline', t`#${i + 1} · score ${p.score}`)),
            h('blockquote', p.snippet.length > 480 ? `${p.snippet.slice(0, 480)}…` : p.snippet)))
        : [h('p.small.muted', r.passages ? t('No passage shares enough words with this text.') : t('Your knowledge base is empty.'))]));
    } catch (err) {
      results.replaceChildren(alertBox('critical', null, err.message));
    } finally {
      busy(searchBtn, false);
    }
  });

  el.append(h('div.stack',
    h('div.grid.g2',
      h('div.card', h('div.card-head', h('h2', t('Upload files'))), h('div.card-body.stack', drop, status)),
      h('div.card', h('div.card-head', h('h2', t('Paste text'))), h('div.card-body', pasteForm))),
    docsCard,
    h('div.card', h('div.card-head', h('h2', t('Test retrieval')), h('span.sub', t('The passages the judge would see for this claim'))),
      h('div.card-body.stack', searchForm, results)),
    h('p.small.muted', t('Only extracted text is stored, never the original file. Documents are private to your account and stay until you delete them.'))));

  await refresh();
}
