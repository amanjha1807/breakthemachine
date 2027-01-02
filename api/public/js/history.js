import { t } from './i18n.js';
import { api } from './api.js';
import { h, icon, toast } from './dom.js';

async function remove(button, question, path, done, onDone) {
  if (!confirm(question)) return;
  button.disabled = true;
  try {
    await api(path, { method: 'DELETE' });
    toast(done);
    await onDone();
  } catch (err) {
    toast(err.message, 'error');
  }
  button.disabled = false;
}

// A small bin at the end of a row in a list. `path` is the item in the API. The row
// itself opens the item, so the click must not reach it.
export function binButton(path, name, onDone) {
  const label = t`Delete ${name}`;
  const b = h('button.icon-btn.bin', { type: 'button', title: label, 'aria-label': label, onclick: e => {
    e.stopPropagation();
    remove(b, t`Delete "${name}"? You can't undo this.`, path, t('Deleted.'), onDone);
  } }, icon('trash'));
  return b;
}

export function deleteButton(path, name, onDone) {
  const b = h('button.btn.danger.no-print', { type: 'button', onclick: () => remove(b, t`Delete "${name}"? You can't undo this.`, path, t('Deleted.'), onDone) }, icon('trash'), t('Delete'));
  return b;
}

export function clearHistoryButton(onDone) {
  const b = h('button.btn.danger.sm', { type: 'button', onclick: () => remove(b,
    t('Delete all your tests, checks and code audits? You can\'t undo this. Your documents, connected models and chat will stay.'),
    '/history', t('Your history is clear.'), onDone) }, icon('trash'), t('Clear all history'));
  return b;
}
