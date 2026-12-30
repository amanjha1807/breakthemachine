import { t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, busy, alertBox, toast } from '../dom.js';

const RESULT = {
  supports: ['good', 'check', t('Verified source'), t('The page exists and supports the sentence.')],
  partially_supports: ['warning', 'help', t('Partly supported'), t('The page is on topic but does not confirm every detail (for example a number).')],
  contradicts: ['critical', 'x', t('Source contradicts the claim'), t('The page says something different from the sentence.')],
  unrelated: ['critical', 'x', t('Source does not support the claim'), t('The page exists, but nothing in it backs up this sentence.')],
  unreachable: ['critical', 'alert', t('Broken or fabricated source'), t('The link does not open a real page.')],
};

const EXAMPLES = [
  [t('Real and supporting'), 'The Eiffel Tower is a wrought-iron lattice tower in Paris.', 'https://en.wikipedia.org/wiki/Eiffel_Tower'],
  [t('Real page, wrong claim'), 'The Eiffel Tower was designed by Leonardo da Vinci.', 'https://en.wikipedia.org/wiki/Eiffel_Tower'],
  [t('Fabricated link'), 'A 2019 study found the Eiffel Tower grows 2 metres every winter.', 'https://en.wikipedia.org/wiki/Eiffel_Tower_Winter_Growth_Study_2019'],
];

export async function citationsPage({ el, meta }) {
  el.append(h('div.page-head', h('div', h('h1', t('Citation check')),
    h('p.sub', t('AI answers often cite links that do not exist, or real pages that say something else. Give the sentence and the link it cites: we open the page safely and check whether it supports that exact sentence.')))));
  if (meta && !meta.judge.configured) el.append(h('div', { style: { marginBottom: '16px' } }, alertBox('warning', t('Judge model not configured'), t('Link reachability is still checked, but support needs the judge. '), h('a', { href: '#/settings' }, t('Setup steps')))));

  const claim = h('input', { type: 'text', id: 'claim', required: true, minlength: 3, maxlength: 400, placeholder: t('The sentence that cites the link') });
  const url = h('input', { type: 'url', id: 'url', required: true, maxlength: 2048, placeholder: 'https://…' });
  const submit = h('button.btn', { type: 'submit' }, icon('link'), t('Check citation'));
  const out = h('div');
  const form = h('form.card.card-pad',
    h('div.stack', { style: { gap: '14px' } },
      h('label.field', { for: 'claim' }, t('Sentence'), claim),
      h('label.field', { for: 'url' }, t('Cited link'), h('span.hint', t('Only public http(s) pages. Private and internal addresses are blocked.')), url),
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
    h('h2', t('Three possible results')),
    h('div.stack.mt', { style: { gap: '12px' } },
      ['supports', 'unrelated', 'unreachable'].map(k => h('div', h(`span.badge.${RESULT[k][0]}`, icon(RESULT[k][1]), RESULT[k][2]), h('p.small.muted.mt-s', RESULT[k][3])))),
    h('p.small.muted.mt', t('Safety: the fetcher only connects to public internet addresses, re-checks every redirect, and limits page size and time.')))));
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
    r.matchedPassage ? h('div.source', h('b', t('Matching passage')), h('blockquote', `“${r.matchedPassage}”`)) : null,
    r.limitations?.length ? h('div.mt', alertBox('info', t('Notes'), r.limitations.map(x => ts(x)).join(' '))) : null);
}
