import { t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, busy, toast, alertBox, empty, when } from '../dom.js';
import { loadMeta } from '../app.js';
import { connectForm } from '../connectForm.js';

export async function modelsPage({ el }) {
  el.append(h('div.page-head', h('div', h('h1', t('Connect your own LLM')),
    h('p.sub', t('Bring any AI model and put it through every test. Only you can see and use the models you connect.')))));

  const listBody = h('div', h('div.card-body', h('div.skeleton')));
  let data = await api('/models');
  const done = h('div', { role: 'status' });
  const { form, reset } = connectForm(data, async saved => {
    done.replaceChildren(connected(saved));
    done.scrollIntoView({ block: 'nearest' });
    await refresh();
  });
  el.append(h('div.stack', done, form,
    h('div.card', h('div.card-head', h('h2', t('Your models'))), listBody)));
  drawList();

  async function refresh() {
    data = await api('/models');
    drawList();
    loadMeta().catch(() => {});
  }

  function drawList() {
    const rows = [...data.items.map(m => ({ ...m, mine: true })), ...data.shared];
    if (!rows.length) return listBody.replaceChildren(h('div.card-body', empty('target', t('No models yet'), t('Connect your first one above.'))));
    listBody.replaceChildren(h('div.table-wrap', h('table',
      h('thead', h('tr', h('th', t('Name')), h('th', t('Model')), h('th', t('Added by')), h('th', h('span.sr-only', t('Actions'))))),
      h('tbody', rows.map(m => h('tr',
        h('td', h('b', m.label)),
        h('td', h('code', m.model), m.baseUrl ? h('div.tiny.muted', m.baseUrl) : null),
        h('td.small', m.mine ? t`You, ${when(m.createdAt)}` : t('This server’s setup')),
        h('td', h('div.row', { style: { justifyContent: 'flex-end' } },
          h('a.btn.ghost.sm', { href: `#/dashboard?model=${encodeURIComponent(m.id)}` }, t('See results')),
          h('a.btn.secondary.sm', { href: `#/redteam?model=${encodeURIComponent(m.id)}` }, t('Test it')),
          m.mine ? removeButton(m) : null))))))));
  }

  // Two clicks instead of a browser dialog.
  function removeButton(m) {
    const b = h('button.btn.danger.sm', { type: 'button', 'aria-label': t`Remove ${m.label}` }, t('Remove'));
    let armed = false;
    b.addEventListener('blur', () => { armed = false; b.textContent = t('Remove'); });
    b.addEventListener('click', async () => {
      if (!armed) { armed = true; b.textContent = t('Click again to remove'); return; }
      busy(b, true, t('Removing…'));
      try {
        await api(`/models/${m.id}`, { method: 'DELETE' });
        toast(t`${m.label} removed. Its finished results are kept.`);
        done.replaceChildren();
        await refresh();
      } catch (err) {
        toast(err.message, 'error');
        busy(b, false);
      }
    });
    return b;
  }

  function connected(m) {
    return alertBox(m.warning ? 'warning' : 'good', t`${m.label} is connected`,
      ts(m.warning) ?? h('span', t('We said hello with a short question, and it replied: '), h('q', m.reply)),
      h('div.row.mt-s',
        h('a.btn.sm', { href: `#/redteam?model=${encodeURIComponent(m.id)}` }, icon('play'), t('Start testing')),
        h('button.btn.secondary.sm', { type: 'button', onclick: () => { done.replaceChildren(); reset(); } }, t('Connect another'))));
  }
}
