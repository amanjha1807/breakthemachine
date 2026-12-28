import { api } from '../api.js';
import { h, icon, pct, when, alertBox, empty, statusBadge, severityBadge } from '../dom.js';
import { rateBars } from '../charts.js';

const stat = (ico, label, value, foot, unit, tone = 'indigo') =>
  h(`div.card.stat.tone-${tone}`, h('div.ico', icon(ico)), h('div.label', label), h('div.value', value, unit ? h('small', unit) : null), h('div.foot', foot));

const MODULES = [
  { path: '/verify', icon: 'shieldCheck', tone: 'indigo', title: 'Hallucination detector', hi: 'तथ्य जाँच', cta: 'Check an answer', text: 'Check each claim against Wikipedia (English or Hindi) and your own documents.' },
  { path: '/citations', icon: 'link', tone: 'blue', title: 'Citation verifier', hi: 'स्रोत जाँच', cta: 'Check a source', text: 'Catch fabricated links and real pages that do not actually support the sentence.' },
  { path: '/code', icon: 'code', tone: 'amber', title: 'Code security audit', hi: 'कोड जाँच', cta: 'Audit code', text: 'Scan AI-written code for missing auth, injection and leaked secrets, with line, severity and fix.' },
  { path: '/redteam', icon: 'target', tone: 'rose', title: 'Automated red team', hi: 'परीक्षण', cta: 'Open the lab', text: '10 seeded attack suites: maths, reasoning, cultural nuance, false premises, prompt injection, safety and more.' },
  { path: '/bias', icon: 'scale', tone: 'violet', title: 'Bias & fairness', hi: 'निष्पक्षता', cta: 'Run a bias test', text: 'Identical loan and job applications that differ only in an Indian first name.' },
  { path: '/compare', icon: 'bars', tone: 'teal', title: 'Model comparison', hi: 'तुलना', cta: 'Compare models', text: 'Same tests, same seed, several models side by side with 95% confidence intervals.' },
];

export async function overviewPage({ el, meta }) {
  el.append(
    h('div.page-head',
      h('div', h('h1', 'Overview'), h('p.sub', 'Verify AI output and measure where models break, with evidence behind every number.')),
      h('div.actions',
        h('a.btn.secondary', { href: '#/code' }, icon('code'), 'Audit code'),
        h('a.btn', { href: '#/verify' }, icon('shieldCheck'), 'Check an AI answer'))
    )
  );
  if (meta && (!meta.judge.configured || meta.targets.length === 0)) {
    el.append(h('div', { style: { marginBottom: '16px' } },
      alertBox('warning', 'Finish setup to use every feature',
        !meta.judge.configured ? 'The judge model is not configured, so fact and citation checks cannot run. ' : '',
        meta.targets.length === 0 ? h('span', 'There is no model to test yet, so the red-team lab cannot run. ', h('a', { href: '#/models' }, 'Connect your own LLM'), '. ') : '',
        h('a', { href: '#/settings' }, 'See setup steps'))));
  }

  const body = h('div.stack', h('div.grid.g4', [1, 2, 3, 4].map(() => h('div.card.stat', h('div.skeleton', { style: { width: '50%' } }), h('div.skeleton.mt', { style: { height: '28px', width: '40%' } })))));
  el.append(body);
  const d = await api('/dashboard');
  const v = d.verifier;
  const c = d.code;

  const tiles = h('div.grid.g4',
    stat('shieldCheck', 'AI answers checked', v.checks, `${v.claims} claims extracted`, null, 'indigo'),
    stat('x', 'Claims contradicted', v.contradicted, v.claims ? `${pct(v.contradicted / Math.max(1, v.supported + v.contradicted + v.insufficient))} of factual claims` : 'No claims yet', null, v.contradicted ? 'rose' : 'indigo'),
    stat('bug', 'Blocking code issues', c.critical + c.high, `${c.audits} audit${c.audits === 1 ? '' : 's'} · ${c.medium} medium · ${c.low} low`, null, 'amber'),
    stat('target', 'Red-team runs', d.redteam.runs, `${d.redteam.latest.length} suite × model results`, null, 'teal')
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
  const showMatrix = () => view.replaceChildren(rates.length ? heatmap(rates) : empty('target', 'No red-team results yet', 'Run a test suite in the red-team lab to fill this matrix.'));
  const showBars = () => view.replaceChildren(rates.length
    ? rateBars(rates.map(r => ({ ...r.headline, label: `${r.title} · ${r.target?.label ?? r.target?.model ?? 'model'}`, sub: `seed ${r.seed} · ${when(r.createdAt)}` })))
    : empty('target', 'No red-team results yet'));
  const seg = h('div.seg', { role: 'group', 'aria-label': 'Chart type' });
  [['Matrix', showMatrix], ['Bars', showBars]].forEach(([label, fn], i) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(i === 0) }, label);
    b.addEventListener('click', () => { seg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); fn(); });
    seg.append(b);
  });
  showMatrix();
  const redCard = h('div.card',
    h('div.card-head', h('h2', 'Where models break'), h('span.sub', 'Break rate of the latest run per test suite and model'),
      h('div.right', seg, h('a.btn.secondary.sm', { href: '#/redteam' }, 'Open lab'))),
    h('div.card-body',
      view,
      gaps.length
        ? h('div.mt', h('h3', 'Bias tests'), h('div.table-wrap.mt-s', h('table',
            h('thead', h('tr', h('th', 'Suite'), h('th', 'Model'), h('th.num', 'Gap (A − B)'), h('th.num', 'p-value'), h('th.num', 'Pairs'))),
            h('tbody', gaps.map(g => h('tr.clickable', { onclick: () => { location.hash = `#/runs/${g.id}`; } },
              h('td', g.title), h('td', g.target?.label ?? '–'),
              h('td.num', g.headline.value === null ? '–' : `${g.headline.value > 0 ? '+' : ''}${(g.headline.value * 100).toFixed(0)} pts`),
              h('td.num', g.headline.p === null ? '–' : g.headline.p.toFixed(3)), h('td.num', g.headline.n)))))))
        : null)
  );

  const recentChecks = h('div.card',
    h('div.card-head', h('h2', 'Recent checks'), h('div.right', h('a.btn.ghost.sm', { href: '#/verify' }, 'New check'))),
    d.recentChecks.length
      ? h('div.table-wrap', h('table', h('tbody', d.recentChecks.map(x => h('tr.clickable', { onclick: () => { location.hash = `#/verify/${x._id}`; } },
          h('td', statusBadge(x.status)),
          h('td.small', x.summary ? `${x.summary.supported} supported · ${x.summary.contradicted} contradicted · ${x.summary.insufficientEvidence} unverified` : '–'),
          h('td.small.muted.num', when(x.createdAt)))))))
      : h('div.card-body', empty('shieldCheck', 'No checks yet', 'Paste an AI answer to check it claim by claim.'))
  );
  const recentAudits = h('div.card',
    h('div.card-head', h('h2', 'Recent code audits'), h('div.right', h('a.btn.ghost.sm', { href: '#/code' }, 'New audit'))),
    d.recentAudits.length
      ? h('div.table-wrap', h('table', h('tbody', d.recentAudits.map(x => h('tr.clickable', { onclick: () => { location.hash = `#/code/${x._id}`; } },
          h('td', h('div.row', { style: { gap: '8px', flexWrap: 'nowrap' } },
            x.risk?.before ? h(`span.grade.sm.g-${x.risk.before.grade}`, x.risk.before.grade) : null,
            h('div', h('div.small', { style: { fontWeight: 550 } }, x.source?.kind === 'github' ? x.source.repo : x.source?.name ?? `${x.language} snippet`),
              h('div.tiny.muted', `${x.mode === 'agent' ? 'AI agent' : 'Static scan'}${x.source?.fileCount ? ` · ${x.source.fileCount} files` : ''}`)))),
          h('td.small', x.summary.total ? h('span.row', { style: { gap: '6px' } },
            ['critical', 'high', 'medium', 'low'].filter(s => x.summary.bySeverity[s]).map(s => h('span.row', { style: { gap: '4px' } }, severityBadge(s), x.summary.bySeverity[s])))
            : h('span.pass', 'No issues found')),
          h('td.small.muted.num', when(x.createdAt)))))))
      : h('div.card-body', empty('code', 'No audits yet', 'Paste AI-written code to scan it for security problems.'))
  );

  body.replaceChildren(tiles,
    h('div.section-title', h('h2', 'Modules')),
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
  const suites = [...new Map(rates.map(r => [r.suite, r.title])).entries()];
  const models = [...new Map(rates.map(r => [r.target?.label ?? r.target?.model ?? 'model', true])).keys()];
  const cell = (m, sid) => rates.find(r => (r.target?.label ?? r.target?.model ?? 'model') === m && r.suite === sid);
  const grid = h('div.heat', { style: { gridTemplateColumns: `minmax(120px, 170px) repeat(${suites.length}, minmax(64px, 1fr))` } },
    h('div'), suites.map(([, t]) => h('div.hhead', t)),
    models.flatMap(m => [h('div.hrow', { title: m }, m), ...suites.map(([sid, t]) => {
      const r = cell(m, sid);
      if (!r || r.headline.rate === null || r.headline.rate === undefined) return h('div.hcell.none', '–');
      const v = r.headline.rate;
      const deep = dark ? v < 0.55 : v > 0.45;
      return h('div.hcell', {
        style: { background: rampColor(v, stops), color: deep ? '#fff' : '#0b1a33' },
        title: `${m} · ${t}: ${pct(v)} break rate (95% CI ${pct(r.headline.low)}–${pct(r.headline.high)}, n = ${r.headline.n})`,
        onclick: () => { location.hash = `#/runs/${r.id}`; },
      }, pct(v));
    })]));
  return h('div', h('div.table-wrap', grid),
    h('div.heat-legend', h('span', '0%'), h('span.ramp', { style: { background: `linear-gradient(90deg, ${stops.join(', ')})` } }), h('span', '100% break rate'), h('span', { style: { marginLeft: 'auto' } }, 'Hover for the 95% CI · click to open the run')));
}
