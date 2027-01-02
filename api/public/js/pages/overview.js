import { t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, pct, pp, when, alertBox, empty, statusBadge } from '../dom.js';
import { modelsFrom } from '../modelStats.js';
import { rateMeter } from './dashboard.js';
import { languageLabel } from './codeLesson.js';
import { binButton, clearHistoryButton } from '../history.js';

const START = [
  { title: t('Check what an AI wrote'), items: [
    { path: '/verify', icon: 'shieldCheck', title: t('Hallucination detector'), text: t('Are the facts right?') },
    { path: '/citations', icon: 'link', title: t('Citation verifier'), text: t('Is the source real?') },
    { path: '/code', icon: 'code', title: t('Code security audit'), text: t('Is the code safe and correct?') },
  ] },
  { title: t('Test an AI model'), items: [
    { path: '/redteam', icon: 'target', title: t('Red-team tests'), text: t('Ten tough tests') },
    { path: '/bias', icon: 'scale', title: t('Bias & fairness'), text: t('Does it treat people equally?') },
    { path: '/compare', icon: 'bars', title: t('Model comparison'), text: t('Which model does best?') },
  ] },
];

const open = path => ({ onclick: () => { location.hash = `#${path}`; } });
const figure = (label, value, foot, path, bad = false) =>
  h(`a.figure${bad ? '.bad' : ''}`, { href: `#${path}` }, h('span.label', label), h('span.value', value), h('span.foot', foot));

export async function overviewPage({ el, meta }) {
  el.append(
    h('div.page-head',
      h('div', h('h1', t('Overview')), h('p.sub', t('See what your AI gets right, where it slips up, and the proof behind every result.'))),
      h('div.actions',
        h('a.btn.secondary', { href: '#/verify' }, icon('shieldCheck'), t('Check an AI answer')),
        h('a.btn', { href: '#/redteam' }, icon('play'), t('Test a model')))));
  if (meta && (!meta.judge.configured || meta.targets.length === 0)) {
    el.append(h('div', { style: { marginBottom: '16px' } },
      alertBox('warning', t('A little setup left'),
        !meta.judge.configured ? t('To check facts and sources, you need a judge model. ') : '',
        meta.targets.length === 0 ? h('span', t('To run tests, you need a model to test. '), h('a', { href: '#/models' }, t('Connect your own LLM')), '. ') : '',
        h('a', { href: '#/settings' }, t('See setup steps')))));
  }

  const body = h('div.stack', h('div.card.card-pad', h('div.skeleton', { style: { height: '48px' } })));
  el.append(body);
  await fill(body);
}

async function fill(body) {
  const d = await api('/dashboard');
  const { verifier: v, code: c } = d;
  const models = modelsFrom(d.redteam.latest);
  const factual = v.supported + v.contradicted + v.insufficient;

  const figures = h('div.card.figures',
    figure(t('AI answers checked'), v.checks, t`${v.claims} facts checked`, '/verify'),
    figure(t('Wrong claims'), v.contradicted, factual ? t`${pct(v.contradicted / factual)} of factual claims` : t('No claims yet'), '/verify', v.contradicted > 0),
    figure(t('Serious code issues'), c.critical + c.high, t`${c.audits} audit${c.audits === 1 ? '' : 's'} · ${c.medium} medium · ${c.low} low`, '/code', c.critical + c.high > 0),
    figure(t('Tests run'), d.redteam.runs, models.length ? t`${models.length} model${models.length === 1 ? '' : 's'} tested` : t('No tests run yet'), '/dashboard'));

  body.replaceChildren(figures,
    h('div.split.overview',
      h('div.stack', modelsCard(models), activityCard(d, () => fill(body))),
      h('div.card.start', START.map(g => h('section', h('h2', g.title), g.items.map(m =>
        h('a.start-item', { href: `#${m.path}` }, h('span.ico', icon(m.icon)), h('span', h('b', m.title), h('span.small.muted', m.text)), icon('chevron', 'chev'))))))));
}

function modelsCard(models) {
  return h('div.card',
    h('div.card-head', h('h2', t('How your models are doing')),
      h('div.right', h('a.btn.secondary.sm', { href: '#/dashboard' }, t('Open the dashboard')))),
    models.length
      ? h('div.table-wrap', h('table.roomy',
          h('thead', h('tr', h('th', t('Model')), h('th', t('Break rate')), h('th', t('Weakest test')), h('th', t('Last test')))),
          h('tbody', models.map(m => h('tr.clickable', open(`/dashboard?model=${encodeURIComponent(m.id)}`),
            h('td', h('a.row-link', { href: `#/dashboard?model=${encodeURIComponent(m.id)}` }, m.label)),
            h('td', m.asked ? rateMeter(m.rate, t`${m.failed} of ${m.asked} failed`) : '–'),
            h('td.small', !m.worst ? '–' : m.worst.headline.rate ? `${ts(m.worst.title)} · ${pct(m.worst.headline.rate)}` : t('None, all passed')),
            h('td.small.muted', when(m.lastAt)))))))
      : h('div.card-body', empty('target', t('No tests run yet'), t('Run a test in the red-team lab and the results will show up here.'))));
}

// Checks, audits and tests in one list, the newest first.
function activityCard(d, reload) {
  const result = r => (!r.headline ? '–' : r.headline.kind === 'gap' ? t`Gap ${pp(r.headline.value)}` : t`${pct(r.headline.rate)} break rate`);
  const items = [
    ...d.recentRuns.map(r => ({ at: r.createdAt, path: `/runs/${r.id}`, item: `/redteam/runs/${r.id}`, icon: 'target', title: ts(r.title), sub: r.target?.label ?? r.targetId, result: r.status === 'completed' ? result(r) : statusBadge(r.status) })),
    ...d.recentChecks.map(x => ({ at: x.createdAt, path: `/verify/${x._id}`, item: `/checks/${x._id}`, icon: 'shieldCheck', title: t('Hallucination check'), sub: null,
      result: x.status === 'completed' && x.summary ? t`${x.summary.supported} supported · ${x.summary.contradicted} contradicted · ${x.summary.insufficientEvidence} unverified` : statusBadge(x.status) })),
    ...d.recentAudits.map(x => ({ at: x.createdAt, path: `/code/${x._id}`, item: `/code/audits/${x._id}`, icon: 'code', title: x.source?.kind === 'github' ? x.source.repo : x.source?.name ?? t`${languageLabel(x.language)} snippet`,
      sub: x.mode === 'agent' ? t('AI agent') : x.mode === 'teach' ? t('Lesson') : t('Static scan'), result: x.summary.total ? t`${x.summary.total} issue${x.summary.total === 1 ? '' : 's'} found` : t('No issues found') })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8);
  return h('div.card',
    h('div.card-head', h('h2', t('Recent activity')), items.length ? h('div.right', clearHistoryButton(reload)) : null),
    items.length
      ? h('div.table-wrap', h('table.roomy', h('tbody', items.map(x => h('tr.clickable', open(x.path),
          h('td', h('div.activity', h('span.ico', icon(x.icon)), h('div', h('a.row-link', { href: `#${x.path}` }, x.title), x.sub ? h('div.tiny.muted', x.sub) : null))),
          h('td.small', x.result),
          h('td.small.muted.num', when(x.at)),
          h('td.bin-cell', binButton(x.item, x.title, reload)))))))
      : h('div.card-body', empty('clock', t('Nothing here yet'), t('Your checks, audits and tests will show up here.'))));
}
