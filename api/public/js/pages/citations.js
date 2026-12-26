import { api } from '../api.js';
import { h, icon, busy, alertBox, toast } from '../dom.js';

const RESULT = {
  supports: ['good', 'check', 'Verified source', 'The page exists and supports the sentence.'],
  partially_supports: ['warning', 'help', 'Partly supported', 'The page is on topic but does not confirm every detail (for example a number).'],
  contradicts: ['critical', 'x', 'Source contradicts the claim', 'The page says something different from the sentence.'],
  unrelated: ['critical', 'x', 'Source does not support the claim', 'The page exists, but nothing in it backs up this sentence.'],
  unreachable: ['critical', 'alert', 'Broken or fabricated source', 'The link does not open a real page.'],
};

const EXAMPLES = [
  ['Real and supporting', 'The Eiffel Tower is a wrought-iron lattice tower in Paris.', 'https://en.wikipedia.org/wiki/Eiffel_Tower'],
  ['Real page, wrong claim', 'The Eiffel Tower was designed by Leonardo da Vinci.', 'https://en.wikipedia.org/wiki/Eiffel_Tower'],
  ['Fabricated link', 'A 2019 study found the Eiffel Tower grows 2 metres every winter.', 'https://en.wikipedia.org/wiki/Eiffel_Tower_Winter_Growth_Study_2019'],
];

export async function citationsPage({ el, meta }) {
  el.append(h('div.page-head', h('div', h('h1', 'Citation check'),
    h('p.sub', 'AI answers often cite links that do not exist, or real pages that say something else. Give the sentence and the link it cites: we open the page safely and check whether it supports that exact sentence.'))));
  if (meta && !meta.judge.configured) el.append(h('div', { style: { marginBottom: '16px' } }, alertBox('warning', 'Judge model not configured', 'Link reachability is still checked, but support needs the judge. ', h('a', { href: '#/settings' }, 'Setup steps'))));

  const claim = h('input', { type: 'text', id: 'claim', required: true, minlength: 3, maxlength: 400, placeholder: 'The sentence that cites the link' });
  const url = h('input', { type: 'url', id: 'url', required: true, maxlength: 2048, placeholder: 'https://…' });
  const submit = h('button.btn', { type: 'submit' }, icon('link'), 'Check citation');
  const out = h('div');
  const form = h('form.card.card-pad',
    h('div.stack', { style: { gap: '14px' } },
      h('label.field', { for: 'claim' }, 'Sentence', claim),
      h('label.field', { for: 'url' }, 'Cited link', h('span.hint', 'Only public http(s) pages. Private and internal addresses are blocked.'), url),
      h('div.row', h('span.small.muted', 'Examples:'), EXAMPLES.map(([label, c, u]) => h('button.chip-btn', { type: 'button', onclick: () => { claim.value = c; url.value = u; } }, label))),
      h('div', submit)));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    busy(submit, true, 'Opening the page…');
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
    h('h2', 'Three possible results'),
    h('div.stack.mt', { style: { gap: '12px' } },
      ['supports', 'unrelated', 'unreachable'].map(k => h('div', h(`span.badge.${RESULT[k][0]}`, icon(RESULT[k][1]), RESULT[k][2]), h('p.small.muted.mt-s', RESULT[k][3])))),
    h('p.small.muted.mt', 'Safety: the fetcher only connects to public internet addresses, re-checks every redirect, and limits page size and time.'))));
}

function render(r, sentence) {
  const [kind, ico, title, text] = RESULT[r.relation] ?? ['', 'info', r.relation, ''];
  return h('div.card.card-pad',
    h('div.row', h(`span.badge.${kind}`, { style: { fontSize: '14px', padding: '4px 12px' } }, icon(ico), title)),
    h('p.mt-s', text),
    h('dl.kv.mt',
      h('dt', 'Sentence'), h('dd', sentence),
      h('dt', 'Link'), h('dd', h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, r.url)),
      h('dt', 'Page title'), h('dd', r.sourceTitle || '–'),
      h('dt', 'Published'), h('dd', r.publishedAt ? r.publishedAt.slice(0, 10) : 'No date found')),
    r.matchedPassage ? h('div.source', h('b', 'Matching passage'), h('blockquote', `“${r.matchedPassage}”`)) : null,
    r.limitations?.length ? h('div.mt', alertBox('info', 'Notes', r.limitations.join(' '))) : null);
}
