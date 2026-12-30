import { t } from './i18n.js';
import { h, icon } from './dom.js';

// Command palette: Ctrl/Cmd + K opens it from anywhere. Type to filter pages
// and actions; arrow keys to move, Enter to run, Esc to close.
let open = null;

export function initCommandPalette(getCommands) {
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      open ? close() : show(getCommands());
    } else if (e.key === 'Escape' && open) close();
  });
}

export const openPalette = getCommands => show(getCommands());

function close() {
  open?.remove();
  open = null;
}

function show(commands) {
  close();
  if (!commands.length) return;
  let sel = 0;
  let shown = commands;
  const input = h('input', { type: 'text', placeholder: t('Search pages and actions…'), 'aria-label': t('Command'), autocomplete: 'off' });
  const list = h('ul', { role: 'listbox' });
  const render = () => {
    list.replaceChildren(...shown.map((c, i) => {
      const li = h('li', { role: 'option', 'aria-selected': String(i === sel) }, icon(c.icon), h('span', c.label), h('span.grp', c.group));
      li.addEventListener('mousemove', () => { if (sel !== i) { sel = i; render(); } });
      li.addEventListener('click', () => run(c));
      return li;
    }));
    if (!shown.length) list.append(h('li', { 'aria-disabled': 'true' }, h('span.muted', t('No matches'))));
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  const run = c => { close(); c.run(); };
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    shown = commands.filter(c => `${c.label} ${c.group} ${c.keywords ?? ''}`.toLowerCase().includes(q));
    sel = 0;
    render();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
    else if (e.key === 'Enter' && shown[sel]) { e.preventDefault(); run(shown[sel]); }
  });
  const box = h('div.cmdk', { role: 'dialog', 'aria-label': t('Command palette') }, input, list,
    h('div.foot', h('span', h('span.kbd', '↑↓'), t(' move')), h('span', h('span.kbd', 'Enter'), t(' open')), h('span', h('span.kbd', 'Esc'), t(' close'))));
  open = h('div.cmdk-backdrop', box);
  open.addEventListener('mousedown', e => { if (e.target === open) close(); });
  document.body.append(open);
  render();
  input.focus();
}
