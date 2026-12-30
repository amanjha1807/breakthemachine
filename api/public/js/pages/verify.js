import { dateTime, locale, t, ts } from '../i18n.js';
import { api, saveJson } from '../api.js';
import { h, icon, toast, busy, alertBox, empty, verdictBadge, statusBadge, when, pct, VERDICT } from '../dom.js';
import { verdictBar } from '../charts.js';
import { go, onLeave } from '../app.js';

const SAMPLES = [
  {
    label: t('English · planted errors'),
    lang: 'en',
    text: 'The Eiffel Tower is a wrought-iron lattice tower in Paris. It was completed in 1925 and was designed by the engineering company of Gustave Eiffel. Canberra is the capital of Australia. The Great Wall of China is easily visible from the Moon with the naked eye.',
  },
  {
    label: 'Hindi · हिंदी',
    lang: 'hi',
    text: 'ताजमहल आगरा में स्थित है। इसका निर्माण मुग़ल बादशाह शाहजहाँ ने करवाया था। भारत की राजधानी मुंबई है।',
  },
  {
    label: t('With a citation'),
    lang: 'en',
    text: 'The Taj Mahal is located in Agra, India. It was commissioned by the Mughal emperor Shah Jahan (https://en.wikipedia.org/wiki/Taj_Mahal). The Moon is about 384,400 km from Earth.',
  },
];

const MODE_LABEL = { auto: t('Wikipedia + documents'), wikipedia: 'Wikipedia', documents: t('My documents') };

const RELATION = {
  supports: ['good', t('Supports the sentence')],
  partially_supports: ['warning', t('Partly supports')],
  contradicts: ['critical', t('Contradicts the sentence')],
  unrelated: ['critical', t('Does not support it')],
  unreachable: ['critical', t('Broken or fake link')],
};

export async function verifyPage({ el, params, meta }) {
  const [id] = params;
  el.append(
    h('div.page-head',
      h('div', h('h1', t('Hallucination check')), h('p.sub', t('Each claim in an AI answer is checked against Wikipedia and your own documents, with the exact source cited.'))),
      id ? h('div.actions', h('a.btn.secondary', { href: '#/verify' }, t('New check'))) : null)
  );
  const layout = h('div.split');
  const mainCol = h('div.stack');
  const side = h('div.stack');
  layout.append(mainCol, side);
  el.append(layout);
  side.append(historyCard());
  if (id) {
    await showCheck(mainCol, id);
    side.replaceChildren(historyCard());
    return;
  }

  if (meta?.evidenceSource === 'offline') mainCol.append(alertBox('warning', t('Offline demo evidence'), t('Wikipedia is replaced by a small bundled set. Add your own documents to the knowledge base for real checks.')));
  if (meta && !meta.judge.configured) mainCol.append(alertBox('warning', t('Judge model not configured'), t('Checks will fail until JUDGE_MODEL is set. '), h('a', { href: '#/settings' }, t('Setup steps'))));
  const text = h('textarea', { id: 'text', rows: 10, maxlength: 12000, required: true, placeholder: t('Paste the AI-generated answer here…') });
  const counter = h('div.counter', '0 / 12,000');
  text.addEventListener('input', () => { counter.textContent = `${text.value.length.toLocaleString(locale)} / 12,000`; });
  const lang = h('select', { id: 'lang' }, h('option', { value: 'en' }, t('English')), h('option', { value: 'hi' }, 'हिंदी (Hindi)'));
  const mode = h('select', { id: 'mode' },
    h('option', { value: 'auto' }, t('Wikipedia, then my documents')),
    h('option', { value: 'wikipedia' }, t('Wikipedia only')),
    h('option', { value: 'documents' }, t('My documents only')));
  const kbNote = h('span.hint', t('Loading knowledge base…'));
  api('/knowledge').then(({ items }) => {
    const n = items.length;
    kbNote.replaceChildren(n ? t`${n} document${n === 1 ? '' : 's'} in your knowledge base · ` : t('No documents yet · '), h('a', { href: '#/knowledge' }, n ? t('Manage') : t('Add documents')));
    if (!n) mode.querySelector('[value="documents"]').disabled = true;
  }).catch(() => kbNote.replaceChildren(''));
  const submit = h('button.btn', { type: 'submit' }, icon('shieldCheck'), t('Verify claims'));
  const form = h('form.card.card-pad',
    h('label.field', { for: 'text' }, t('AI answer'), h('span.hint', t('English, Hindi or Hinglish · 20 to 12,000 characters · only this text is sent'))),
    text, counter,
    h('div.row.mt-s', h('span.small.muted', t('Try a sample:')), SAMPLES.map(s => h('button.chip-btn', { type: 'button', onclick: () => { text.value = s.text; lang.value = s.lang; text.dispatchEvent(new Event('input')); } }, s.label))),
    h('div.form-row.mt',
      h('label.field', { for: 'mode' }, t('Evidence source'), kbNote, mode),
      h('label.field', { for: 'lang' }, t('Wikipedia language'), h('span.hint', t('Hindi uses hi.wikipedia.org')), lang)),
    h('div.row.mt', submit, h('span.small.muted', t('Raw text is deleted automatically after 7 days.')))
  );
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (text.value.trim().length < 20) return toast(t('Please paste at least 20 characters.'), 'error');
    busy(submit, true, t('Submitting…'));
    try {
      const { id: newId } = await api('/checks', { method: 'POST', body: { text: text.value, lang: lang.value, evidenceMode: mode.value } });
      go(`/verify/${newId}`);
    } catch (err) {
      busy(submit, false);
      toast(err.message, 'error');
    }
  });
  mainCol.append(form, howItWorks());
}

function howItWorks() {
  const step = (n, title, d) => h('div', h('div.badge.info', t`Step ${n}`), h('h3.mt-s', title), h('p.small.muted.mt-s', d));
  return h('div.card.card-pad',
    h('h2', t('How a check works')),
    h('div.grid.g4.mt', step(1, t('Extract claims'), t('The judge model splits the answer into atomic claims and marks opinions as not checkable.')),
      step(2, t('Retrieve evidence'), t('Each claim is searched on Wikipedia and, if needed, in your documents (BM25 search). Only retrieved passages can be cited.')),
      step(3, t('Grade'), t('The judge compares the claim with the passages only. It must cite a passage for any decisive verdict.')),
      step(4, t('Safety rules'), t('Plain-code rules then downgrade weak verdicts, e.g. a number not in the source.')))
  );
}

function historyCard() {
  const list = h('div', h('div.card-body', h('div.skeleton')));
  const card = h('div.card', h('div.card-head', h('h2', t('Your checks'))), list);
  api('/checks?limit=12').then(({ items }) => {
    list.replaceChildren(items.length
      ? h('div.table-wrap', h('table', h('tbody', items.map(c => h('tr.clickable', { onclick: () => go(`/verify/${c._id}`) },
          h('td', statusBadge(c.status), h('div.tiny.muted.mt-s', `${MODE_LABEL[c.evidenceMode] ?? 'Wikipedia'} · ${when(c.createdAt)}`)),
          h('td.small.num', c.summary ? h('div', h('span.fail', c.summary.contradicted), ' / ', c.summary.factual) : '–'))))))
      : h('div.card-body', empty('shieldCheck', t('No checks yet'))));
  }).catch(() => list.replaceChildren(h('div.card-body.muted.small', t('Could not load history.'))));
  return card;
}

async function showCheck(col, id) {
  const steps = [t('Queued'), t('Extracting claims'), t('Finding evidence'), t('Grading')];
  const wait = h('div.card.card-pad', h('div.row', h('span.spinner'), h('b', t('Checking claims…'))),
    h('p.small.muted.mt-s', t('This usually takes 10 to 60 seconds, depending on the number of claims. Free AI plans limit requests per minute, so a long answer can take a few minutes.')),
    h('div.steps', steps.map((s, i) => h(`span.step${i === 0 ? '.on' : ''}`, s))));
  col.append(wait);
  let stopped = false;
  onLeave(() => { stopped = true; });
  let tick = 0;
  for (;;) {
    let check;
    try {
      check = await api(`/checks/${id}`);
    } catch (err) {
      wait.replaceWith(alertBox('critical', t('Could not load this check'), err.message));
      return;
    }
    if (stopped) return;
    if (check.status === 'completed') return wait.replaceWith(renderResult(check));
    if (check.status === 'failed') {
      wait.replaceWith(h('div.stack', alertBox('critical', t('The check failed'), ts(check.error) ?? t('Unknown error')), originalText(check)));
      return;
    }
    tick++;
    const active = check.status === 'queued' ? 0 : Math.min(3, 1 + Math.floor(tick / 4));
    wait.querySelectorAll('.step').forEach((s, i) => { s.className = `step${i < active ? ' done' : i === active ? ' on' : ''}`; });
    await new Promise(r => setTimeout(r, 1500));
    if (stopped) return;
  }
}

const originalText = c => h('details.card.card-pad', h('summary', t('Original text')), h('p.pre-wrap.mt-s.small', c.text));

function renderResult(c) {
  const s = c.summary;
  const tile = (label, value, kind) => h(`div.card.stat.tone-${{ pass: 'teal', fail: 'rose' }[kind] ?? 'indigo'}`, h('div.label', label), h('div.value', { class: kind ? `${kind}` : '' }, value));
  const head = h('div.card.card-pad',
    h('div.row', h('h2', t('Verification report')), h('span.badge.outline', MODE_LABEL[c.evidenceMode] ?? 'Wikipedia'), c.evidenceMode !== 'documents' ? h('span.badge.outline', c.lang === 'hi' ? 'हिंदी' : t('English')) : null,
      h('div.row', { style: { marginLeft: 'auto' } },
        h('button.btn.secondary.sm.no-print', { onclick: () => window.print() }, icon('printer'), t('Print / PDF')),
        h('button.btn.secondary.sm.no-print', { onclick: () => saveJson(c, `check-${c._id}.json`) }, icon('download'), 'JSON'),
        h('button.btn.danger.sm.no-print', { onclick: async () => {
          if (!confirm(t('Delete this check and its text now?'))) return;
          await api(`/checks/${c._id}`, { method: 'DELETE' });
          toast(t('Check deleted.'));
          go('/verify');
        } }, icon('trash'), t('Delete')))),
    h('div.grid.g4.mt',
      tile(t('Claims found'), s.totalClaims),
      tile(t('Supported'), s.supported, 'pass'),
      tile(t('Contradicted'), s.contradicted, 'fail'),
      tile(t('Could not verify'), s.insufficientEvidence)),
    h('div.mt', verdictBar(s)),
    s.fromDocuments && c.evidenceMode === 'auto' ? h('div.mt', alertBox('info', t`${s.fromDocuments} claim${s.fromDocuments === 1 ? ' was' : 's were'} decided from your documents`, t('Wikipedia had no clear answer for them, so passages from your knowledge base were used.'))) : null,
    s.evidenceErrors ? h('div.mt', alertBox('warning', t`${s.evidenceErrors} claim(s) could not be checked`, t('The evidence source could not be reached for them, so they are marked "Could not verify". Run the check again later.'))) : null,
    h('p.small.muted.mt', t`Evidence coverage: ${pct(s.coverage)} of factual claims got a decisive verdict. `,
      t('There is no single "truth score": one wrong sentence does not make the whole answer false.')),
    h('p.tiny.muted.mt-s', t`Judge: ${c.judgeModel ?? '–'} · prompt v${c.promptVersion ?? '–'} · ${dateTime(c.createdAt)}`)
  );

  const claims = h('div.stack', { style: { gap: '10px' } },
    h('h2', t('Claims')),
    c.claims.length ? c.claims.map(cl => h(`div.claim.${cl.verdict}`,
      h('div.row', { style: { justifyContent: 'space-between' } }, h('div.claim-text', cl.text), verdictBadge(cl.verdict)),
      cl.correctFact ? h('div.claim-fact', h('b', t('Correct fact')), h('p', cl.correctFact)) : null,
      cl.explanation ? h('p.claim-expl', ts(cl.explanation)) : null,
      cl.sources.map(src => h(`div.source${src.kind === 'document' ? '.doc' : ''}`,
        src.kind === 'document'
          ? h('div.row', { style: { gap: '6px' } }, icon('file'), h('b', src.title), h('span.badge.info', t('Your document')))
          : h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, icon('globe'), ` ${src.title}`),
        h('blockquote', `“${src.snippet.slice(0, 420)}${src.snippet.length > 420 ? '…' : ''}”`),
        src.retrievedAt ? h('div.tiny.muted.mt-s', t`Retrieved ${dateTime(src.retrievedAt)}`) : null))
    )) : empty('help', t('No claims were found in this text.'))
  );

  const cites = c.citations.length
    ? h('div.card',
        h('div.card-head', h('h2', t('Citations')), h('span.sub', t('Does the link open, and does the page support the exact sentence?'))),
        h('div.table-wrap', h('table',
          h('thead', h('tr', h('th', t('Link')), h('th', t('Result')), h('th', t('Matching passage')))),
          h('tbody', c.citations.map(ct => {
            const [kind, label] = RELATION[ct.relation] ?? ['', ct.relation];
            return h('tr',
              h('td', h('a', { href: ct.url, target: '_blank', rel: 'noopener noreferrer' }, ct.sourceTitle || ct.url), h('div.tiny.muted', ct.publishedAt ? t`Published ${ct.publishedAt.slice(0, 10)}` : t('No publication date'))),
              h('td', h(`span.badge.${kind}`, label), ct.limitations?.length ? h('div.tiny.muted.mt-s', ct.limitations.map(x => ts(x)).join(' ')) : null),
              h('td.small', h('div.cell-full', ct.matchedPassage ?? '–')));
          })))))
    : null;

  return h('div.stack', head, claims, cites, originalText(c));
}
