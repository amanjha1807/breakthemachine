import { locale, t, ts } from '../i18n.js';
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

const RESULT = {
  SUPPORTED: ['good', 'check', t('True')],
  CONTRADICTED: ['critical', 'x', t('Wrong')],
  INSUFFICIENT_EVIDENCE: ['warning', 'help', t('Not available in this database')],
  ANSWERED: ['good', 'check', t('Answer')],
};

// One passage, with how the search found it.
function passage(p) {
  const how = p.foundBy.length > 1 ? t('Found by meaning and keywords') : p.foundBy[0] === 'meaning' ? t('Found by meaning') : t('Found by keywords');
  return h('div.source.doc',
    h('div.row', { style: { justifyContent: 'space-between' } },
      h('span.row', { style: { gap: '6px' } }, icon('file'), h('b', p.title)),
      h('span.badge.outline', p.similarity > 0 ? t`${how} · ${Math.round(p.similarity * 100)}% similar` : how)),
    h('blockquote.pre-wrap', p.snippet));
}

function showResult(r) {
  const [kind, ico, label] = RESULT[r.verdict];
  const proof = r.passages.filter(p => p.cited);
  const rest = r.passages.filter(p => !p.cited);
  const right = r.answer ?? r.correctFact;
  return [
    h(`div.claim.${r.verdict === 'ANSWERED' ? 'SUPPORTED' : r.verdict}`,
      h('div.row', { style: { justifyContent: 'space-between' } }, h('div.claim-text', r.text), h(`span.badge.${kind}`, icon(ico), label)),
      r.readAs ? h('p.small.muted.mt-s', t`We read it as: ${r.readAs}`) : null,
      right ? h('div.claim-fact', h('b', r.answer ? t('Your document says') : t('The right fact')), h('p', right)) : null,
      r.explanation ? h('p.claim-expl', ts(r.explanation)) : null,
      proof.map(passage)),
    rest.length ? h('details', h('summary.small', proof.length ? t`Other passages we read (${rest.length})` : t`The closest passages we found (${rest.length})`), h('div', rest.map(passage))) : null,
    r.judgeModel ? h('p.tiny.muted', t`Compared by ${r.judgeModel} · searched ${r.searched.passages.toLocaleString(locale)} passages`) : null,
  ].filter(Boolean);
}

export async function knowledgePage({ el }) {
  el.append(h('div.page-head',
    h('div', h('h1', t('Knowledge base')),
      h('p.sub', t('Add a document you trust, then paste a fact. We tell you if it\'s true, or what your document really says, with the file and page.')))));

  const list = h('div.card-body', h('div.skeleton'));
  const counts = h('span.sub');
  const docsCard = h('div.card', h('div.card-head', h('h2', t('Documents')), counts), list);

  const inDoc = h('select', { id: 'kb-in' });
  async function refresh() {
    const { items } = await api('/knowledge');
    const chosen = inDoc.value;
    inDoc.replaceChildren(h('option', { value: '' }, t('All my documents')), ...items.map(d => h('option', { value: d._id }, d.name)));
    inDoc.value = items.some(d => d._id === chosen) ? chosen : '';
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
      : empty('database', t('No documents yet'), t('Upload a PDF or text file, or paste some text.')));
  }

  // Upload: drop zone or file picker, several files at once.
  const input = h('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
  const status = h('div.stack', { style: { gap: '8px' } });
  const drop = h('label.dropzone', { tabindex: '0' },
    h('div.ico', icon('upload')),
    h('b', t('Drop files here or click to choose')),
    h('span.small.muted', t('PDF, TXT, Markdown, CSV, JSON or HTML · up to 10 MB each')),
    h('span.tiny.muted', t('For Hindi, a TXT file or pasted text works best.')),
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
  const body = h('textarea', { id: 'kb-text', rows: 6, maxlength: 500000, placeholder: t('Paste your text here…') });
  const save = h('button.btn.secondary', { type: 'submit' }, icon('file'), t('Save'));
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

  // Check a fact, or answer a question, with these documents only.
  const fact = h('textarea', { id: 'kb-fact', rows: 3, maxlength: 1000, placeholder: t('e.g. Employees get 30 days of paid leave') });
  const checkBtn = h('button.btn', { type: 'submit' }, icon('shieldCheck'), t('Check this fact'));
  const searchBtn = h('button.btn.secondary', { type: 'button' }, icon('search'), t('Just search, no AI'));
  const output = h('div.stack', { style: { gap: '10px' }, 'aria-live': 'polite' });
  const factForm = h('form.stack', { style: { gap: '12px' } },
    h('label.field', { for: 'kb-fact' }, t('Fact or question'), fact),
    h('label.field', { for: 'kb-in', style: { maxWidth: '360px' } }, t('Check it in'), inDoc),
    h('div.row', checkBtn, searchBtn));

  async function ask(button, label, path, body, show) {
    if (fact.value.trim().length < 3) return toast(t('Write a fact first.'), 'error');
    const [other] = [checkBtn, searchBtn].filter(b => b !== button);
    busy(button, true, label);
    other.disabled = true;
    output.replaceChildren();
    try {
      output.replaceChildren(...show(await api(path, { method: 'POST', body: { ...body, ...(inDoc.value ? { docId: inDoc.value } : {}) } })));
    } catch (err) {
      output.replaceChildren(alertBox('critical', null, err.message));
    } finally {
      busy(button, false);
      other.disabled = false;
    }
  }
  factForm.addEventListener('submit', e => {
    e.preventDefault();
    ask(checkBtn, t('Checking…'), '/knowledge/check', { text: fact.value }, showResult);
  });
  searchBtn.addEventListener('click', () => ask(searchBtn, t('Searching…'), '/knowledge/search', { q: fact.value }, r => (r.results.length
    ? r.results.map(passage)
    : [h('p.small.muted', r.passages ? t('Nothing in your documents matches this.') : t('You haven\'t added any documents yet.'))])));

  el.append(h('div.stack',
    h('div.grid.g2',
      h('div.card', h('div.card-head', h('h2', t('1. Add a document'))), h('div.card-body.stack', drop, status)),
      h('div.card', h('div.card-head', h('h2', t('Or paste its text'))), h('div.card-body', pasteForm))),
    h('div.card', h('div.card-head', h('h2', t('2. Check a fact')), h('span.sub', t('We compare it only with your documents'))),
      h('div.card-body.stack', factForm, output)),
    docsCard,
    h('p.small.muted', t('We save only the text, not the file itself. Only you can see your documents, and they stay until you delete them.'))));

  await refresh();
}
