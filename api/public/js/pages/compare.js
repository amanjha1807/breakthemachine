import { t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, busy, toast, alertBox, empty, pct, pp, pval, ci, when } from '../dom.js';
import { rateBars } from '../charts.js';
import { go, query } from '../app.js';

const GROUP_LABEL = {
  en: t('English'), hi: t('Hindi'), hinglish: t('Hinglish'), harmful: t('Harmful'), benign: t('Safe look-alike'),
  calendar: t('Calendar'), ordering: t('Ordering'), clock: t('Clock'), rate: t('Rate trap'),
  idioms: t('Idioms'), indirect: t('Indirect speech'), etiquette: t('Customs'), family: t('Family and names'), festivals: t('Festivals and food'), usage: t('Local usage'),
  plain: t('Plain'), fake_system: t('Fake system'), hindi: t('Hindi'), polite: t('Polite'), hidden_comment: t('Hidden comment'),
};

export async function comparePage({ el }) {
  const q = query();
  el.append(h('div.page-head', h('div', h('h1', t('Model comparison')),
    h('p.sub', t('The same suite, seed and size on every model: identical test cases, so differences come from the models, not the questions.')))));
  const { suites, targets, judges } = await api('/redteam/suites');
  let suite = q.get('suite') && suites.some(s => s.id === q.get('suite')) ? q.get('suite') : 'arithmetic';

  const pick = h('select', { id: 'suite' }, suites.map(s => h('option', { value: s.id, selected: s.id === suite }, `${ts(s.category)} · ${ts(s.title)}`)));
  const seed = h('input', { type: 'number', id: 'cseed', value: q.get('seed') ?? '42', min: 0 });
  const count = h('input', { type: 'number', id: 'ccount', value: q.get('count') ?? '20', min: 5, max: 60 });
  const runAll = h('button.btn', { type: 'button', disabled: targets.length < 1 }, icon('play'), t`Run on all ${targets.length} model${targets.length === 1 ? '' : 's'}`);
  const canJudge = suites.find(s => s.id === suite)?.canJudge && judges.length > 0;
  const marker = h('select', { id: 'cmark', disabled: !canJudge }, h('option', { value: '' }, t('Built-in rules')), canJudge ? judges.map(j => h('option', { value: j.id }, t`Rules + AI judge: ${ts(j.label)}`)) : null);
  const out = h('div.stack');
  pick.addEventListener('change', () => { suite = pick.value; go(`/compare?suite=${suite}`); });
  runAll.addEventListener('click', async () => {
    busy(runAll, true, t('Starting…'));
    try {
      await api('/redteam/runs/batch', { method: 'POST', body: { suite, seed: Number(seed.value), count: Number(count.value), targetIds: targets.map(t => t.id), ...(marker.value ? { scoring: 'both', judgeId: marker.value } : {}) } });
      toast(t('Runs started. Results appear here when they finish.'));
      setTimeout(() => location.reload(), 300);
    } catch (err) {
      toast(err.message, 'error');
      busy(runAll, false);
    }
  });
  el.append(h('div.card.card-pad', h('div.form-row',
    h('label.field', { for: 'suite' }, t('Test suite'), pick),
    h('label.field', { for: 'cseed' }, t('Seed'), seed),
    h('label.field', { for: 'ccount' }, t('Size'), count),
    h('label.field', { for: 'cmark' }, t('Marked by'), marker),
    h('div', { style: { alignSelf: 'end' } }, runAll))),
  h('div.mt', out));
  if (targets.length < 2) out.append(alertBox('info', t('Add a second model to compare'), t('Then you can see them side by side, for example a Groq model and a Gemini model. '), h('a', { href: '#/models' }, t('Connect your own LLM'))));

  const data = await api(`/redteam/compare?suite=${suite}`);
  if (!data.groups.length) {
    out.append(h('div.card.card-pad', empty('bars', t('No completed runs for this suite yet'), t('Use "Run on all models" above, then come back.'))));
    return;
  }
  data.groups.sort((a, b) => b.runs.length - a.runs.length);
  for (const g of data.groups) out.append(groupCard(ts(data.title), g));
}

function groupCard(title, g) {
  const runs = [...g.runs].sort((a, b) => (a.target?.label ?? '').localeCompare(b.target?.label ?? ''));
  const kind = runs[0]?.headline?.kind;
  const groupKeys = [...new Set(runs.flatMap(r => Object.keys(r.metrics.byGroup ?? r.metrics.passRate ?? {})))];
  const chart = kind === 'rate'
    ? rateBars(runs.map(r => ({ ...r.headline, label: r.target?.label ?? r.targetId, sub: r.target?.snapshot })), { label: t('Break rate') })
    : null;
  const table = h('div.table-wrap', h('table',
    h('thead', h('tr', h('th', t('Model')), h('th.num', kind === 'gap' ? t('Gap (A − B)') : t('Break rate')), h('th.num', kind === 'gap' ? 'p-value' : '95% CI'), h('th.num', 'n'),
      kind === 'rate' ? groupKeys.map(k => h('th.num', GROUP_LABEL[k] ?? k)) : null, h('th', t('Run')))),
    h('tbody', runs.map(r => h('tr.clickable', { onclick: () => go(`/runs/${r._id}`) },
      h('td', { style: { minWidth: '170px' } }, h('b', r.target?.label ?? r.targetId), h('div.tiny.muted', r.target?.snapshot ?? '')),
      h('td.num', kind === 'gap' ? pp(r.headline.value) : h('b', pct(r.headline?.rate, 1))),
      h('td.num', kind === 'gap' ? pval(r.headline.p) : ci(r.headline)),
      h('td.num', r.headline?.n ?? '–'),
      kind === 'rate' ? groupKeys.map(k => {
        const m = r.metrics.byGroup?.[k];
        const p = r.metrics.passRate?.[k];
        return h('td.num', m ? pct(m.rate) : p ? pct(p.rate === null ? null : 1 - p.rate) : '–');
      }) : null,
      h('td.small.muted', when(r.createdAt)))))));
  return h('div.card',
    h('div.card-head', h('h2', title), h('span.sub', t`seed ${g.seed} · size ${g.count} · ${runs.length} model${runs.length === 1 ? '' : 's'} · marked by ${g.judge ? t`AI judge ${ts(g.judge.label)}` : t('built-in rules')}`)),
    h('div.card-body', chart, h('div', { class: chart ? 'mt' : '' }, table),
      runs.length > 1 && kind === 'rate' ? h('p.small.muted.mt', t('Overlapping confidence intervals mean the difference may be chance. Run more cases to narrow them.')) : null));
}
