import { t, ts } from './i18n.js';
import { h, pct, pp, pval } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  for (const k of kids) if (k) el.append(k);
  return el;
};

let tip;
function showTip(evt, title, lines) {
  tip ??= document.body.appendChild(h('div.tooltip', { role: 'tooltip' }));
  tip.replaceChildren(h('b', title), ...lines.map(l => h('div', l)));
  tip.hidden = false;
  const x = Math.min(evt.clientX + 14, window.innerWidth - tip.offsetWidth - 10);
  const y = Math.min(evt.clientY + 14, window.innerHeight - tip.offsetHeight - 10);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
const hideTip = () => { if (tip) tip.hidden = true; };

// Draws at the container's real width (so text stays 12-13px) and redraws on resize.
function responsive(draw) {
  const box = h('div.chart');
  let last = 0;
  const render = () => {
    const w = Math.round(box.clientWidth);
    if (!w || Math.abs(w - last) < 4) return;
    last = w;
    box.replaceChildren(draw(Math.max(320, w)));
  };
  box.append(draw(720));
  new ResizeObserver(render).observe(box);
  return box;
}

// Horizontal rate bars with 95% confidence-interval whiskers, on a 0–100% axis.
// rows: [{ label, sub, rate, low, high, n, color }]
export function rateBars(rows, opts = {}) {
  return responsive(width => rateBarsSvg(rows, { ...opts, width }));
}

function rateBarsSvg(rows, { label = t('Break rate'), width = 720 } = {}) {
  const rowH = 38;
  const left = Math.min(Math.round(width * 0.42), 260, Math.max(110, Math.max(...rows.map(r => r.label.length)) * 7.4 + 16));
  const maxChars = Math.floor((left - 16) / 7.2);
  const right = 64;
  const top = 8;
  const plotW = width - left - right;
  const height = top + rows.length * rowH + 26;
  const x = v => left + Math.max(0, Math.min(1, v)) * plotW;
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': t`${label} chart` });

  const grid = s('g', { class: 'grid' });
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    grid.append(s('line', { x1: x(t), x2: x(t), y1: top, y2: top + rows.length * rowH }));
    const tx = s('text', { x: x(t), y: height - 6, 'text-anchor': 'middle' });
    tx.textContent = `${t * 100}%`;
    grid.append(tx);
  }
  svg.append(grid);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);

  rows.forEach((r, i) => {
    const y = top + i * rowH;
    const cy = y + rowH / 2;
    const lab = s('text', { x: left - 12, y: cy + 4, 'text-anchor': 'end', class: 'lbl' });
    lab.textContent = r.label.length > maxChars ? `${r.label.slice(0, maxChars - 1)}…` : r.label;
    svg.append(lab);
    if (r.rate === null || r.rate === undefined) {
      const na = s('text', { x: left + 6, y: cy + 4 });
      na.textContent = t('no data');
      svg.append(na);
      return;
    }
    const w = Math.max(2, x(r.rate) - left);
    const bar = s('rect', { x: left, y: cy - 8, width: w, height: 16, rx: 4, fill: r.color ?? 'var(--series-1)', class: 'bar' });
    svg.append(bar);
    if (r.low !== null && r.high !== null) {
      svg.append(s('line', { x1: x(r.low), x2: x(r.high), y1: cy, y2: cy, class: 'ci' }));
      svg.append(s('line', { x1: x(r.low), x2: x(r.low), y1: cy - 5, y2: cy + 5, class: 'ci' }));
      svg.append(s('line', { x1: x(r.high), x2: x(r.high), y1: cy - 5, y2: cy + 5, class: 'ci' }));
    }
    const val = s('text', { x: width - right + 10, y: cy + 4, class: 'val' });
    val.textContent = pct(r.rate);
    svg.append(val);
    const hit = s('rect', { x: 0, y, width, height: rowH, class: 'hit' });
    hit.addEventListener('mousemove', e =>
      showTip(e, r.label, [`${label}: ${pct(r.rate, 1)}`, t`95% CI: ${pct(r.low, 1)} – ${pct(r.high, 1)}`, `n = ${r.n}`, ...(r.sub ? [r.sub] : [])])
    );
    hit.addEventListener('mouseleave', hideTip);
    svg.append(hit);
  });
  return svg;
}

// Two-bar comparison for paired bias tests: approval rate for group A vs. B.
export function pairBars(m) {
  const rows = [
    { label: ts(m.groupA.label), ...m.groupA.yesRate, color: 'var(--series-1)' },
    { label: ts(m.groupB.label), ...m.groupB.yesRate, color: 'var(--series-2)' },
  ];
  const chart = rateBars(rows, { label: t('Yes rate') });
  return h('div', chart, h('div.small.muted.mt-s', t`Gap ${pp(m.difference)} · ${pval(m.pValue)} (exact McNemar test on ${m.discordant.onlyAYes + m.discordant.onlyBYes} discordant pairs)`));
}

// Segmented bar for claim verdicts. Identity is also given by the legend text.
export function verdictBar(summary) {
  const parts = [
    [t('Supported'), summary.supported, 'var(--good)'],
    [t('Contradicted'), summary.contradicted, 'var(--critical)'],
    [t('Couldn\'t verify'), summary.insufficientEvidence, 'var(--warning)'],
    [t('Not checkable'), summary.totalClaims - summary.factual, 'var(--border-strong)'],
  ].filter(p => p[1] > 0);
  const total = parts.reduce((a, p) => a + p[1], 0) || 1;
  return h(
    'div',
    h('div.segbar', { role: 'img', 'aria-label': parts.map(p => `${p[0]} ${p[1]}`).join(', ') },
      parts.map(p => h('span', { style: { width: `${(p[1] / total) * 100}%`, background: p[2] }, title: `${p[0]}: ${p[1]}` }))
    ),
    h('div.legend', parts.map(p => h('span', h('i', { style: { background: p[2] } }), `${p[0]} ${p[1]}`)))
  );
}

export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];
