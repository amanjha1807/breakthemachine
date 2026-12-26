// h('div.card', { onclick }, child, ...) builds DOM safely: text is always set as
// text, never parsed as HTML, so content from users or models cannot inject markup.
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  // Anything that is not a plain object (text, numbers including 0, nodes, arrays) is a child.
  if (props !== undefined && (props === null || typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') el.value = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clear = el => { el.replaceChildren(); return el; };

// ---------- Icons (inline SVG, stroke style) ----------
const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  check: 'M20 6 9 17l-5-5',
  shield: 'M12 3 4 6v6c0 5 3.4 8.5 8 9 4.6-.5 8-4 8-9V6z',
  shieldCheck: 'M12 3 4 6v6c0 5 3.4 8.5 8 9 4.6-.5 8-4 8-9V6z M9 12l2 2 4-4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  code: 'm8 6-6 6 6 6 M16 6l6 6-6 6',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  scale: 'M12 3v18 M5 21h14 M3 8l4-1 4 1 M13 8l4-1 4 1 M7 7l-3 7a3 3 0 0 0 6 0z M17 7l-3 7a3 3 0 0 0 6 0z',
  bars: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  flask: 'M9 3h6 M10 3v6L4 19a1.5 1.5 0 0 0 1.3 2h13.4a1.5 1.5 0 0 0 1.3-2L14 9V3 M7 15h10',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  x: 'M18 6 6 18 M6 6l12 12',
  alert: 'M12 9v4 M12 17h.01 M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 16v-4 M12 8h.01',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3 M12 17h.01',
  minus: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M8 12h8',
  play: 'M6 4l14 8-14 8z',
  download: 'M12 3v12 M7 10l5 5 5-5 M5 21h14',
  printer: 'M6 9V3h12v6 M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2 M6 14h12v7H6z',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M2 12h20 M12 2a15 15 0 0 1 0 20 M12 2a15 15 0 0 0 0 20',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2',
  refresh: 'M21 12a9 9 0 1 1-2.6-6.4L21 8 M21 3v5h-5',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6',
  bug: 'M8 8V6a4 4 0 0 1 8 0v2 M6 8h12v6a6 6 0 0 1-12 0z M12 14v6 M3 13h3 M18 13h3 M4 7l2 2 M20 7l-2 2 M4 19l2-2 M20 19l-2-2',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  github: 'M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21',
  chevron: 'M9 6l6 6-6 6',
  logo: 'M12 3 4.5 6v5.5c0 4.5 3.1 8.2 7.5 9.5 4.4-1.3 7.5-5 7.5-9.5V6z M9 12l2 2 4-4',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  database: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3z M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  upload: 'M12 16V4 M7 9l5-5 5 5 M5 20h14',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  languages: 'M4 5h8 M8 3v2 M10 5c-1 4-3.5 7-6 8.5 M6 9c1.2 2 3 3.6 5 4.5 M13 21l4-10 4 10 M14.5 17.5h5',
};
export function icon(name, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name] ?? PATHS.info);
  svg.append(p);
  return svg;
}

// ---------- Feedback ----------
export function toast(message, kind = 'info') {
  let box = document.querySelector('.toasts');
  if (!box) {
    box = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    document.body.append(box);
  }
  const t = h(`div.toast${kind === 'error' ? '.error' : ''}`, message);
  box.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 7000 : 4000);
}

export const alertBox = (kind, title, ...body) =>
  h(`div.alert.${kind}`, { role: kind === 'critical' ? 'alert' : null }, icon(kind === 'good' ? 'check' : kind === 'info' ? 'info' : 'alert'), h('div', title ? h('b', title) : null, title && body.length ? h('div', body) : body));

const saved = new WeakMap();
export function busy(button, on, label) {
  if (on) {
    saved.set(button, [...button.childNodes]);
    button.disabled = true;
    button.replaceChildren(h('span.spinner'), label ?? 'Working…');
  } else {
    button.disabled = false;
    if (saved.has(button)) button.replaceChildren(...saved.get(button));
    saved.delete(button);
  }
}

export const empty = (ico, title, sub) => h('div.empty', icon(ico), h('div', h('b', title)), sub ? h('div.small', sub) : null);

// ---------- Formatting ----------
export const bytes = n => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const pct = (x, digits = 0) => (x === null || x === undefined || Number.isNaN(x) ? '–' : `${(x * 100).toFixed(digits)}%`);
export const pp = x => (x === null || x === undefined ? '–' : `${x > 0 ? '+' : ''}${(x * 100).toFixed(0)} pts`);
export const ci = r => (r && r.rate !== null && r.rate !== undefined ? `${pct(r.low)}–${pct(r.high)}` : '–');
export const pval = p => (p === null || p === undefined ? '–' : p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);
export function when(d) {
  const t = new Date(d);
  const diff = (Date.now() - t) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return t.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const VERDICT = {
  SUPPORTED: { label: 'Supported', hi: 'प्रमाण समर्थन करता है', kind: 'good', icon: 'check' },
  CONTRADICTED: { label: 'Contradicted', hi: 'प्रमाण विरोध करता है', kind: 'critical', icon: 'x' },
  INSUFFICIENT_EVIDENCE: { label: 'Could not verify', hi: 'पुष्टि नहीं हो सकी', kind: 'warning', icon: 'help' },
  NOT_CHECKABLE: { label: 'Not checkable', hi: 'जाँच योग्य नहीं', kind: '', icon: 'minus' },
};
export const verdictBadge = v => {
  const m = VERDICT[v] ?? VERDICT.NOT_CHECKABLE;
  return h(`span.badge${m.kind ? `.${m.kind}` : ''}`, { title: m.hi }, icon(m.icon), m.label);
};

export const SEVERITY = {
  critical: { label: 'Critical', kind: 'critical', icon: 'alert' },
  high: { label: 'High', kind: 'serious', icon: 'alert' },
  medium: { label: 'Medium', kind: 'warning', icon: 'info' },
  low: { label: 'Low', kind: '', icon: 'info' },
};
export const severityBadge = s => {
  const m = SEVERITY[s] ?? SEVERITY.low;
  return h(`span.badge${m.kind ? `.${m.kind}` : ''}`, icon(m.icon), m.label);
};

export const statusBadge = s =>
  ({
    queued: h('span.badge', icon('clock'), 'Queued'),
    processing: h('span.badge.info', h('span.spinner', { style: { width: '11px', height: '11px' } }), 'Running'),
    completed: h('span.badge.good', icon('check'), 'Completed'),
    failed: h('span.badge.critical', icon('x'), 'Failed'),
  })[s] ?? h('span.badge', s);

export const oracleBadge = o =>
  ({
    exact: h('span.badge.good', { title: 'Graded by code with a computed answer key' }, 'Exact grading'),
    keyword: h('span.badge.info', { title: 'Graded by code: the answer must state the corrected fact' }, 'Keyword grading'),
    heuristic: h('span.badge.warning', { title: 'Graded by a detector; read stored answers to confirm' }, 'Heuristic grading'),
  })[o] ?? null;
