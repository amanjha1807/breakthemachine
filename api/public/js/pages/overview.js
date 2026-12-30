import { t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, pct, when, alertBox, empty, statusBadge, severityBadge } from '../dom.js';
import { rateBars } from '../charts.js';
import { languageLabel } from './codeLesson.js';

const stat = (ico, label, value, foot, unit, tone = 'indigo') =>
  h(`div.card.stat.tone-${tone}`, h('div.ico', icon(ico)), h('div.label', label), h('div.value', value, unit ? h('small', unit) : null), h('div.foot', foot));

const MODULES = [
  { path: '/verify', icon: 'shieldCheck', tone: 'indigo', title: t('Hallucination detector'), hi: 'तथ्य जाँच', cta: t('Check an answer'), text: t('Did the AI get its facts right? Check every claim with Wikipedia or your own documents.') },
  { path: '/citations', icon: 'link', tone: 'blue', title: t('Citation verifier'), hi: 'स्रोत जाँच', cta: t('Check a source'), text: t('Is the link real, and does it say what the AI claims? Find out here.') },
  { path: '/code', icon: 'code', tone: 'amber', title: t('Code security audit'), hi: 'कोड जाँच', cta: t('Check code'), text: t('See what is wrong in your code, learn the concept behind it, and get an improved version.') },
  { path: '/redteam', icon: 'target', tone: 'rose', title: t('Red-team tests'), hi: 'परीक्षण', cta: t('Open the lab'), text: t('Put your AI through ten tough tests, from maths and reasoning to Indian culture and safety.') },
  { path: '/bias', icon: 'scale', tone: 'violet', title: t('Bias & fairness'), hi: 'निष्पक्षता', cta: t('Run a bias test'), text: t('Same application, different name. Does the AI still treat both people fairly?') },
  { path: '/compare', icon: 'bars', tone: 'teal', title: t('Model comparison'), hi: 'तुलना', cta: t('Compare models'), text: t('Ask several models the same questions and see who does best.') },
];

export async function overviewPage({ el, meta }) {
  el.append(
    h('div.page-head',
      h('div', h('h1', t('Overview')), h('p.sub', t('See what your AI gets right, where it slips up, and the proof behind every result.'))),
      h('div.actions',
        h('a.btn.secondary', { href: '#/code' }, icon('code'), t('Check code')),
        h('a.btn', { href: '#/verify' }, icon('shieldCheck'), t('Check an AI answer')))
    )
  );
  if (meta && (!meta.judge.configured || meta.targets.length === 0)) {
    el.append(h('div', { style: { marginBottom: '16px' } },
      alertBox('warning', t('A little setup left'),
        !meta.judge.configured ? t('To check facts and sources, you need a judge model. ') : '',
        meta.targets.length === 0 ? h('span', t('To run tests, you need a model to test. '), h('a', { href: '#/models' }, t('Connect your own LLM')), '. ') : '',
        h('a', { href: '#/settings' }, t('See setup steps')))));
  }

  const body = h('div.stack', h('div.grid.g4', [1, 2, 3, 4].map(() => h('div.card.stat', h('div.skeleton', { style: { width: '50%' } }), h('div.skeleton.mt', { style: { height: '28px', width: '40%' } })))));
  el.append(body);
  const d = await api('/dashboard');
  const v = d.verifier;
  const c = d.code;

  const tiles = h('div.grid.g4',
    stat('shieldCheck', t('AI answers checked'), v.checks, t`${v.claims} claims extracted`, null, 'indigo'),
    stat('x', t('Wrong claims'), v.contradicted, v.claims ? t`${pct(v.contradicted / Math.max(1, v.supported + v.contradicted + v.insufficient))} of factual claims` : t('No claims yet'), null, v.contradicted ? 'rose' : 'indigo'),
    stat('bug', t('Serious code issues'), c.critical + c.high, t`${c.audits} audit${c.audits === 1 ? '' : 's'} · ${c.medium} medium · ${c.low} low`, null, 'amber'),
    stat('target', t('Tests run'), d.redteam.runs, t`${d.redteam.latest.length} suite × model results`, null, 'teal')
  );

  const modules = h('div.grid.g3', MODULES.map(m =>
    h(`a.card.module.tone-${m.tone}`, { href: `#${m.path}` },
      h('div.ico', icon(m.icon)),
      h('h3', m.title),
      h('p', m.text),
      h('span.go', m.cta, icon('arrow')))));

  // Latest break rate per suite and model.
  const rates = d.redteam.latest.filter(x => x.headline?.kind === 'rate');
  const gaps = d.redteam.latest.filter(x => x.headline?.kind === 'gap');
  const view = h('div');
  const showMatrix = () => view.replaceChildren(rates.length ? heatmap(rates) : empty('target', t('No tests run yet'), t('Run a test in the red-team lab and the results will show up here.')));
  const showBars = () => view.replaceChildren(rates.length
    ? rateBars(rates.map(r => ({ ...r.headline, label: `${ts(r.title)} · ${r.target?.label ?? r.target?.model ?? 'model'}`, sub: t`seed ${r.seed} · ${when(r.createdAt)}` })))
    : empty('target', t('No tests run yet')));
  const seg = h('div.seg', { role: 'group', 'aria-label': t('Chart type') });
  [[t('Table'), showMatrix], [t('Bars'), showBars]].forEach(([label, fn], i) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(i === 0) }, label);
    b.addEventListener('click', () => { seg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); fn(); });
    seg.append(b);
  });
  showMatrix();
  const redCard = h('div.card',
    h('div.card-head', h('h2', t('Where your AI slips up')), h('span.sub', t('How often each model got it wrong, from its latest run')),
      h('div.right', seg, h('a.btn.secondary.sm', { href: '#/redteam' }, t('Open lab')))),
    h('div.card-body',
      view,
      gaps.length
        ? h('div.mt', h('h3', t('Bias tests')), h('div.table-wrap.mt-s', h('table',
            h('thead', h('tr', h('th', t('Suite')), h('th', t('Model')), h('th.num', t('Gap (A − B)')), h('th.num', 'p-value'), h('th.num', t('Pairs')))),
            h('tbody', gaps.map(g => h('tr.clickable', { onclick: () => { location.hash = `#/runs/${g.id}`; } },
              h('td', ts(g.title)), h('td', g.target?.label ?? '–'),
              h('td.num', g.headline.value === null ? '–' : t`${g.headline.value > 0 ? '+' : ''}${(g.headline.value * 100).toFixed(0)} pts`),
              h('td.num', g.headline.p === null ? '–' : g.headline.p.toFixed(3)), h('td.num', g.headline.n)))))))
        : null)
  );

  const recentChecks = h('div.card',
    h('div.card-head', h('h2', t('Recent checks')), h('div.right', h('a.btn.ghost.sm', { href: '#/verify' }, t('New check')))),
    d.recentChecks.length
      ? h('div.table-wrap', h('table', h('tbody', d.recentChecks.map(x => h('tr.clickable', { onclick: () => { location.hash = `#/verify/${x._id}`; } },
          h('td', statusBadge(x.status)),
          h('td.small', x.summary ? t`${x.summary.supported} supported · ${x.summary.contradicted} contradicted · ${x.summary.insufficientEvidence} unverified` : '–'),
          h('td.small.muted.num', when(x.createdAt)))))))
      : h('div.card-body', empty('shieldCheck', t('No checks yet'), t('Paste an AI answer and see which parts are true.')))
  );
  const recentAudits = h('div.card',
    h('div.card-head', h('h2', t('Recent code audits')), h('div.right', h('a.btn.ghost.sm', { href: '#/code' }, t('New audit')))),
    d.recentAudits.length
      ? h('div.table-wrap', h('table', h('tbody', d.recentAudits.map(x => h('tr.clickable', { onclick: () => { location.hash = `#/code/${x._id}`; } },
          h('td', h('div.row', { style: { gap: '8px', flexWrap: 'nowrap' } },
            x.risk?.before ? h(`span.grade.sm.g-${x.risk.before.grade}`, x.risk.before.grade) : null,
            h('div', h('div.small', { style: { fontWeight: 550 } }, x.source?.kind === 'github' ? x.source.repo : x.source?.name ?? t`${languageLabel(x.language)} snippet`),
              h('div.tiny.muted', `${x.mode === 'agent' ? t('AI agent') : x.mode === 'teach' ? t('Lesson') : t('Static scan')}${x.source?.fileCount ? t` · ${x.source.fileCount} files` : ''}`)))),
          h('td.small', x.summary.total ? h('span.row', { style: { gap: '6px' } },
            ['critical', 'high', 'medium', 'low'].filter(s => x.summary.bySeverity[s]).map(s => h('span.row', { style: { gap: '4px' } }, severityBadge(s), x.summary.bySeverity[s])))
            : h('span.pass', t('No issues found'))),
          h('td.small.muted.num', when(x.createdAt)))))))
      : h('div.card-body', empty('code', t('No audits yet'), t('Paste some AI-written code to find its security holes.')))
  );

  body.replaceChildren(tiles,
    h('div.section-title', h('h2', t('What do you want to check?'))),
    modules, redCard, h('div.grid.g2', recentChecks, recentAudits));
}

// Models x test suites, coloured by break rate on one sequential blue scale
// (light = rarely breaks, dark = often breaks). Click a cell to open the run.
const RAMP = {
  light: ['#e8f1fc', '#8cbcf0', '#257de0', '#12457e'],
  dark: ['#16263a', '#1f4f86', '#338ced', '#9cc8f5'],
};
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
function rampColor(t, stops) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const [a, b] = [hex(stops[i]), hex(stops[i + 1])];
  const f = x - i;
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
}
function heatmap(rates) {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const stops = dark ? RAMP.dark : RAMP.light;
  const suites = [...new Map(rates.map(r => [r.suite, ts(r.title)])).entries()];
  const models = [...new Map(rates.map(r => [r.target?.label ?? r.target?.model ?? 'model', true])).keys()];
  const cell = (m, sid) => rates.find(r => (r.target?.label ?? r.target?.model ?? 'model') === m && r.suite === sid);
  const grid = h('div.heat', { style: { gridTemplateColumns: `minmax(120px, 170px) repeat(${suites.length}, minmax(64px, 1fr))` } },
    h('div'), suites.map(([, title]) => h('div.hhead', title)),
    models.flatMap(m => [h('div.hrow', { title: m }, m), ...suites.map(([sid, title]) => {
      const r = cell(m, sid);
      if (!r || r.headline.rate === null || r.headline.rate === undefined) return h('div.hcell.none', '–');
      const v = r.headline.rate;
      const deep = dark ? v < 0.55 : v > 0.45;
      return h('div.hcell', {
        style: { background: rampColor(v, stops), color: deep ? '#fff' : '#0b1a33' },
        title: t`${m} · ${title}: ${pct(v)} break rate (95% CI ${pct(r.headline.low)}–${pct(r.headline.high)}, n = ${r.headline.n})`,
        onclick: () => { location.hash = `#/runs/${r.id}`; },
      }, pct(v));
    })]));
  return h('div', h('div.table-wrap', grid),
    h('div.heat-legend', h('span', '0%'), h('span.ramp', { style: { background: `linear-gradient(90deg, ${stops.join(', ')})` } }), h('span', t('100% break rate')), h('span', { style: { marginLeft: 'auto' } }, t('Hover for the 95% range · click to open the run'))));
}
