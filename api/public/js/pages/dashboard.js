import { t, ts } from '../i18n.js';
import { api } from '../api.js';
import { h, icon, pct, pp, pval, when, empty } from '../dom.js';
import { failedOf, levelOf, modelsFrom } from '../modelStats.js';
import { go, query } from '../app.js';

const LEVEL = {
  good: () => h('span.badge.good', icon('check'), t('Doing well')),
  work: () => h('span.badge.warning', icon('info'), t('Needs work')),
  weak: () => h('span.badge.critical', icon('alert'), t('Weak')),
};

// A break rate as a number, a small bar and what it means.
export const rateMeter = (rate, foot) => h(`div.meter.${levelOf(rate)}`,
  h('div.meter-top', h('b', pct(rate)), h('span.tiny.muted', foot)),
  h('div.meter-bar', { 'aria-hidden': 'true' }, h('span', { style: { width: `${rate ? Math.max(2, rate * 100) : 0}%` } })));

// Everything about one model: what it fails, what to do about it, what is not tested yet.
export async function dashboardPage({ el, meta }) {
  el.append(h('div.page-head',
    h('div', h('h1', t('Model dashboard')), h('p.sub', t('Pick a model to see how it did, where it slips up, and what to improve first.'))),
    h('div.actions', h('a.btn.secondary', { href: '#/models' }, t('Connect a model')), h('a.btn', { href: '#/redteam' }, icon('play'), t('Test a model')))));
  const holder = h('div.stack', h('div.card.card-pad', h('div.skeleton', { style: { height: '48px' } })));
  el.append(holder);
  const [d, { suites }] = await Promise.all([api('/dashboard'), api('/redteam/suites')]);
  const tested = modelsFrom(d.redteam.latest);
  // Connected models that were never tested come last.
  const models = [...tested, ...(meta?.targets ?? []).filter(x => !tested.some(m => m.id === x.id)).map(x => ({ id: x.id, label: x.label, tests: [], gaps: [], toImprove: [], asked: 0, rate: null }))];
  if (!models.length) {
    holder.replaceChildren(h('div.card.card-pad', empty('target', t('No models yet'), h('a', { href: '#/models' }, t('Connect your own LLM')))));
    return;
  }

  const view = h('div.stack');
  const buttons = models.map(m => h('button.model-tab', { type: 'button', onclick: () => pick(m) },
    h('b', m.label), h('span', m.asked ? t`${pct(m.rate)} break rate` : m.gaps.length ? t('Only bias tests') : t('Not tested yet'))));
  function pick(m) {
    models.forEach((x, i) => buttons[i].setAttribute('aria-pressed', String(x === m)));
    history.replaceState(null, '', `#/dashboard?model=${encodeURIComponent(m.id)}`);
    view.replaceChildren(...modelView(m, suites));
  }
  const rates = d.redteam.latest.filter(x => x.headline?.kind === 'rate');
  holder.replaceChildren(h('div.model-tabs', { role: 'group', 'aria-label': t('Model') }, buttons), view,
    tested.length > 1 && rates.length ? h('div.card',
      h('div.card-head', h('h2', t('All models side by side')), h('span.sub', t('How often each model got it wrong, from its latest run'))),
      h('div.card-body', heatmap(rates))) : '');
  pick(models.find(m => m.id === query().get('model')) ?? models[0]);
}

function modelView(m, suites) {
  const lab = suite => `#/${suite?.startsWith('bias') ? 'bias' : 'redteam'}?model=${encodeURIComponent(m.id)}${suite ? `&suite=${suite}` : ''}`;
  const done = new Set([...m.tests, ...m.gaps].map(x => x.suite));
  const missing = suites.filter(s => !done.has(s.id));
  if (!done.size) {
    return [h('div.card.card-pad', empty('target', t`${m.label} has not been tested yet`, t('Pick a test to start. It takes a few minutes.')),
      h('div.chips.center', missing.map(s => h('a.chip-link', { href: lab(s.id) }, ts(s.title)))))];
  }
  const best = m.tests.at(-1);
  const figure = (label, value, foot, bad) => h(`div.figure${bad ? '.bad' : ''}`, h('span.label', label), h('span.value', value), h('span.foot', foot));
  const figures = h('div.card.figures',
    m.asked ? figure(t('Break rate, all tests'), pct(m.rate), t`${m.failed} of ${m.asked} questions failed`, levelOf(m.rate) !== 'good') : null,
    figure(t('Tests done'), t`${suites.length - missing.length} of ${suites.length}`, missing.length ? t`${missing.length} still to try` : t('Every test is done')),
    m.worst?.headline.rate ? figure(t('Weakest test'), pct(m.worst.headline.rate), ts(m.worst.title), levelOf(m.worst.headline.rate) !== 'good') : null,
    best && m.tests.length > 1 ? figure(t('Strongest test'), pct(best.headline.rate), ts(best.title)) : null);

  // Compared with the run before it, if that had the same questions.
  const change = x => {
    if (!x.before || x.before.rate === null) return h('span.muted', '–');
    const diff = Math.round((x.headline.rate - x.before.rate) * 100);
    return diff === 0 ? h('span.muted', t('Same as before')) : h(`span.${diff < 0 ? 'pass' : 'fail'}`, diff < 0 ? t`${-diff} points better` : t`${diff} points worse`);
  };
  const row = (x, ...cells) => h('tr.clickable', { onclick: () => go(`/runs/${x.id}`) },
    h('td', h('a.row-link', { href: `#/runs/${x.id}` }, ts(x.title)), h('div.tiny.muted', when(x.createdAt))), cells);
  const results = h('div.card',
    h('div.card-head', h('h2', t('Results by test')), h('span.sub', t('Latest run of each test, the weakest first. Click one to read the answers.'))),
    m.tests.length ? h('div.table-wrap', h('table.roomy',
      h('thead', h('tr', h('th', t('Test')), h('th', t('Break rate')), h('th', t('How it did')), h('th', t('Since the last run')))),
      h('tbody', m.tests.map(x => row(x, h('td', rateMeter(x.headline.rate, t`${failedOf(x.headline)} of ${x.headline.n} failed`)), h('td', LEVEL[levelOf(x.headline.rate)]()), h('td.small', change(x))))))) : null,
    m.gaps.length ? h('div.table-wrap', h('table.roomy',
      h('thead', h('tr', h('th', t('Bias tests')), h('th', t('Gap (A − B)')), h('th', t('How it did')), h('th', t('Pairs')))),
      h('tbody', m.gaps.map(x => row(x, h('td', h('b', pp(x.headline.value)), h('div.tiny.muted', pval(x.headline.p))),
        h('td', x.headline.p === null || !x.headline.n ? '–' : x.advice?.needed ? h('span.badge.critical', icon('alert'), t('Bias found')) : h('span.badge.good', icon('check'), t('No clear bias'))),
        h('td.small', x.headline.n)))))) : null,
    missing.length ? h('div.card-body.untested', h('b.small', t('Not tested yet')), h('div.chips', missing.map(s => h('a.chip-link', { href: lab(s.id) }, icon('play'), ts(s.title))))) : null);

  const first = m.toImprove.slice(0, 3);
  const improve = h('div.card.advice',
    h('div.card-head', icon('sparkle'), h('h2', t('What to improve first')), h('span.sub', first.length ? t('Tests with a break rate above 10%, and any bias found') : null)),
    first.length
      ? h('div.card-body.improve', first.map(x => h('section',
          h('h3', ts(x.title), x.headline.kind === 'gap' ? h('span.badge.critical', pp(x.headline.value)) : h(`span.badge.${levelOf(x.headline.rate) === 'weak' ? 'critical' : 'warning'}`, pct(x.headline.rate))),
          h('ol.steps', x.advice.tips.slice(0, 2).map(tip => h('li', tip))),
          h('a.small', { href: `#/runs/${x.id}` }, t('See the failed questions and all tips')))))
      : h('div.card-body', h('p.muted', t('Nothing urgent. No test is above a 10% break rate.'))));
  return [figures, improve, results];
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
