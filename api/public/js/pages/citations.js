import { t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, busy, alertBox, toast } from '../dom.js';

const RESULT = {
  supports: ['good', 'check', t('The source checks out'), t('The page is real and says the same thing.')],
  partially_supports: ['warning', 'help', t('Partly backed up'), t('The page is about this, but doesn\'t confirm everything (a number, for example).')],
  contradicts: ['critical', 'x', t('The source says otherwise'), t('The page says something different.')],
  unrelated: ['critical', 'x', t('The source doesn\'t back this up'), t('The page is real, but this isn\'t on it.')],
  unreachable: ['critical', 'alert', t('Broken or made-up link'), t('The link does not open a real page.')],
};

const EXAMPLES = [
  [t('Real page, right claim'), 'The Eiffel Tower is a wrought-iron lattice tower in Paris.', 'https://en.wikipedia.org/wiki/Eiffel_Tower'],
  [t('Real page, wrong claim'), 'The Eiffel Tower was designed by Leonardo da Vinci.', 'https://en.wikipedia.org/wiki/Eiffel_Tower'],
  [t('Made-up link'), 'A 2019 study found the Eiffel Tower grows 2 metres every winter.', 'https://en.wikipedia.org/wiki/Eiffel_Tower_Winter_Growth_Study_2019'],
];

export async function citationsPage({ el, meta }) {
  el.append(h('div.page-head', h('div', h('h1', t('Citation check')),
    h('p.sub', t('AI often gives links that don\'t exist, or real pages that say something else. Paste the sentence and its link, and we\'ll open the page and check.')))));
  if (meta && !meta.judge.configured) el.append(h('div', { style: { marginBottom: '16px' } }, alertBox('warning', t('Judge model not configured'), t('We can still check if the link opens. To check what the page says, you need a judge model. '), h('a', { href: '#/settings' }, t('Setup steps')))));

  const claim = h('input', { type: 'text', id: 'claim', required: true, minlength: 3, maxlength: 400, placeholder: t('What did the AI say?') });
  const url = h('input', { type: 'url', id: 'url', required: true, maxlength: 2048, placeholder: 'https://…' });
  const submit = h('button.btn', { type: 'submit' }, icon('link'), t('Check citation'));
  const out = h('div');
  const form = h('form.card.card-pad',
    h('div.stack', { style: { gap: '14px' } },
      h('label.field', { for: 'claim' }, t('Sentence'), claim),
      h('label.field', { for: 'url' }, t('Link it gave'), h('span.hint', t('Public web pages only.')), url),
      h('div.row', h('span.small.muted', t('Examples:')), EXAMPLES.map(([label, c, u]) => h('button.chip-btn', { type: 'button', onclick: () => { claim.value = c; url.value = u; } }, label))),
      h('div', submit)));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    busy(submit, true, t('Opening the page…'));
    out.replaceChildren();
    try {
      const r = await api('/citations/check', { method: 'POST', body: { claimText: claim.value, url: url.value } });
      out.replaceChildren(render(r, claim.value));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy(submit, false);
    }
  });
  el.append(h('div.split', h('div.stack', form, out), h('div.card.card-pad',
    h('h2', t('What you might find')),
    h('div.stack.mt', { style: { gap: '12px' } },
      ['supports', 'unrelated', 'unreachable'].map(k => h('div', h(`span.badge.${RESULT[k][0]}`, icon(RESULT[k][1]), RESULT[k][2]), h('p.small.muted.mt-s', RESULT[k][3])))),
    h('p.small.muted.mt', t('We open links safely: only public addresses, with limits on size and time.')))));
}

function render(r, sentence) {
  const [kind, ico, title, text] = RESULT[r.relation] ?? ['', 'info', r.relation, ''];
  return h('div.card.card-pad',
    h('div.row', h(`span.badge.${kind}`, { style: { fontSize: '14px', padding: '4px 12px' } }, icon(ico), title)),
    h('p.mt-s', text),
    h('dl.kv.mt',
      h('dt', t('Sentence')), h('dd', sentence),
      h('dt', t('Link')), h('dd', h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, r.url)),
      h('dt', t('Page title')), h('dd', r.sourceTitle || '–'),
      h('dt', t('Published')), h('dd', r.publishedAt ? r.publishedAt.slice(0, 10) : t('No date found'))),
    r.matchedPassage ? h('div.source', h('b', t('What the page says')), h('blockquote', `“${r.matchedPassage}”`)) : null,
    r.limitations?.length ? h('div.mt', alertBox('info', t('Notes'), r.limitations.map(x => ts(x)).join(' '))) : null);
}
