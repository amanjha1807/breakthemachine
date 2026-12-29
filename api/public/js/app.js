import { api, session, setUnauthorizedHandler } from './api.js';
import { h, icon, clear, toast, busy, alertBox } from './dom.js';
import { overviewPage } from './pages/overview.js';
import { verifyPage } from './pages/verify.js';
import { citationsPage } from './pages/citations.js';
import { codePage } from './pages/code.js';
import { redteamPage, runPage } from './pages/redteam.js';
import { comparePage } from './pages/compare.js';
import { proofPage } from './pages/proof.js';
import { modelsPage } from './pages/models.js';
import { settingsPage } from './pages/settings.js';
import { knowledgePage } from './pages/knowledge.js';
import { guidePage } from './pages/guide.js';
import { guideLauncher } from './guide.js';
import { initCommandPalette, openPalette } from './cmdk.js';
import { landingPage, replayPage } from './landing.js';

const root = document.getElementById('root');
export const state = { meta: null };

const NAV = [
  { group: 'Workspace', items: [{ path: '/', label: 'Overview', hi: 'सारांश', icon: 'home' }, { path: '/guide', label: 'AI guide', hi: 'मार्गदर्शक', icon: 'help' }] },
  {
    group: 'Verify',
    items: [
      { path: '/verify', label: 'Hallucination check', hi: 'तथ्य जाँच', icon: 'shieldCheck' },
      { path: '/knowledge', label: 'Knowledge base', hi: 'दस्तावेज़', icon: 'database' },
      { path: '/citations', label: 'Citation check', hi: 'स्रोत जाँच', icon: 'link' },
      { path: '/code', label: 'Code security audit', hi: 'कोड जाँच', icon: 'code' },
    ],
  },
  {
    group: 'Attack',
    items: [
      { path: '/models', label: 'Connect your LLM', hi: 'अपना मॉडल जोड़ें', icon: 'sparkle' },
      { path: '/redteam', label: 'Red-team lab', hi: 'परीक्षण', icon: 'target' },
      { path: '/bias', label: 'Bias & fairness', hi: 'निष्पक्षता', icon: 'scale' },
      { path: '/compare', label: 'Model comparison', hi: 'तुलना', icon: 'bars' },
    ],
  },
  {
    group: 'Proof',
    items: [
      { path: '/proof', label: 'Benchmarks', hi: 'प्रमाण', icon: 'flask' },
      { path: '/settings', label: 'Settings', hi: 'सेटिंग', icon: 'cog' },
    ],
  },
];

// The menu name of a page, or undefined if there is no such page.
export const pageName = path => NAV.flatMap(g => g.items).find(i => i.path === path)?.label;

const ROUTES = [
  [/^\/$/, overviewPage, 'Overview'],
  [/^\/guide$/, guidePage, 'AI guide'],
  [/^\/verify(?:\/([a-f0-9]{24}))?$/, verifyPage, 'Hallucination check'],
  [/^\/knowledge$/, knowledgePage, 'Knowledge base'],
  [/^\/citations$/, citationsPage, 'Citation check'],
  [/^\/code(?:\/([a-f0-9]{24}))?$/, codePage, 'Code security audit'],
  [/^\/models$/, modelsPage, 'Connect your LLM'],
  [/^\/redteam$/, ctx => redteamPage(ctx, 'all'), 'Red-team lab'],
  [/^\/bias$/, ctx => redteamPage(ctx, 'bias'), 'Bias & fairness'],
  [/^\/runs\/([a-f0-9]{24})$/, runPage, 'Red-team run'],
  [/^\/compare$/, comparePage, 'Model comparison'],
  [/^\/proof$/, proofPage, 'Benchmarks & reproduce'],
  [/^\/settings$/, settingsPage, 'Setup & privacy'],
];

export const go = path => { location.hash = `#${path}`; };
const currentPath = () => (location.hash.slice(1) || '/').split('?')[0];
export const query = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

// Every page can register a cleanup (stop polling) that runs when you leave it.
let cleanups = [];
export const onLeave = fn => cleanups.push(fn);

function setTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('btm.theme', t);
}

let shell;
function buildShell() {
  const nav = h('nav.nav', { 'aria-label': 'Main' },
    NAV.map(g =>
      h('div.nav-group', h('div.nav-label', g.group),
        g.items.map(i => h('a', { href: `#${i.path}`, dataset: { path: i.path } }, icon(i.icon), h('span', i.label)))
      )
    )
  );
  const sidebar = h('aside.sidebar',
    h('a.brand', { href: '#/' }, h('div.brand-mark', icon('logo')), h('div', h('div.brand-name', 'BreakTheMachine'), h('div.brand-sub', 'AI assurance platform'))),
    nav,
    h('div.sidebar-foot',
      h('div.user', h('span.avatar', (session.email ?? '?').slice(0, 1).toUpperCase()), h('span', session.email ?? '')),
      h('button.icon-btn', { 'aria-label': 'Sign out', title: 'Sign out', onclick: logout }, icon('logout'))
    )
  );
  const title = h('div.crumbs');
  const themeBtn = h('button.icon-btn', {
    'aria-label': 'Toggle dark mode',
    title: 'Toggle dark mode',
    onclick: () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      setTheme(next);
      themeBtn.replaceChildren(icon(next === 'dark' ? 'sun' : 'moon'));
    },
  }, icon(document.documentElement.getAttribute('data-theme') === 'dark' ? 'sun' : 'moon'));
  const status = h('div.row.top-status', { style: { gap: '6px' } });
  const menuBtn = h('button.btn.ghost.sm.menu-btn', { 'aria-label': 'Open menu', onclick: () => sidebar.classList.toggle('open') }, icon('menu'));
  const content = h('main.content', { id: 'content', tabindex: '-1' });
  const cmdBtn = h('button.cmd-trigger', { type: 'button', onclick: () => openPalette(commands), 'aria-label': 'Open command palette' },
    icon('search'), h('span', 'Search or jump to…'), h('span.kbd', navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K'));
  const topbar = h('header.topbar', menuBtn, title, h('div.spacer'), cmdBtn, status, themeBtn);
  const guide = guideLauncher();
  root.replaceChildren(h('div.shell', sidebar, h('div.main', topbar, content), guide.el));
  shell = { guide, sidebar, nav, title, content, status };
  renderStatus();
}

function renderStatus() {
  const m = state.meta;
  if (!shell || !m) return;
  shell.status.replaceChildren(
    h(`a.badge${m.judge.configured ? '.good' : '.warning'}`, { href: '#/settings', style: { textDecoration: 'none' }, title: m.judge.model ?? 'Judge model not configured' },
      h('span.dot'), m.judge.configured ? 'Judge ready' : 'Judge not set'),
    h(`a.badge${m.targets.length ? '.good' : '.warning'}`, { href: '#/models', style: { textDecoration: 'none' } },
      h('span.dot'), m.targets.length ? `${m.targets.length} model${m.targets.length > 1 ? 's' : ''} to test` : 'No test models')
  );
}

// Everything the command palette can do.
function commands() {
  const pages = NAV.flatMap(g => g.items.map(i => ({ label: i.label, group: g.group, icon: i.icon, run: () => go(i.path) })));
  return [
    ...pages,
    { label: 'Check an AI answer', group: 'Action', icon: 'shieldCheck', keywords: 'verify hallucination new', run: () => go('/verify') },
    { label: 'Start AI agent code audit', group: 'Action', icon: 'sparkle', keywords: 'security agent code scan', run: () => go('/code') },
    { label: 'Upload a document', group: 'Action', icon: 'upload', keywords: 'rag knowledge pdf file', run: () => go('/knowledge') },
    { label: 'Run a red-team suite', group: 'Action', icon: 'target', keywords: 'attack test model', run: () => go('/redteam') },
    { label: 'Connect your own LLM', group: 'Action', icon: 'sparkle', keywords: 'add model api key ollama openai groq gemini', run: () => go('/models') },
    { label: 'Ask the AI guide', group: 'Action', icon: 'help', keywords: 'chat chatbot assistant help question', run: () => go('/guide') },
    { label: 'Compare models', group: 'Action', icon: 'bars', run: () => go('/compare') },
    { label: 'Toggle dark mode', group: 'Preference', icon: 'moon', keywords: 'theme light', run: () => document.querySelector('.icon-btn[aria-label="Toggle dark mode"]')?.click() },
    { label: 'Sign out', group: 'Account', icon: 'logout', run: () => logout() },
  ];
}
initCommandPalette(() => (session.token ? commands() : []));

export async function loadMeta() {
  const meta = await api('/meta');
  // The server's own models, plus the ones this user connected.
  if (session.token) meta.targets = await api('/models').then(m => [...meta.targets, ...m.items]).catch(() => meta.targets);
  state.meta = meta;
  renderStatus();
  return state.meta;
}

async function route() {
  for (const fn of cleanups.splice(0)) {
    try { fn(); } catch { /* ignore */ }
  }
  if (!session.token) {
    const p = currentPath();
    if (p === '/') return landingPage(root);
    if (p === '/replay') return replayPage(root);
    return authScreen(p === '/signup' ? 'register' : 'login');
  }
  if (['/signin', '/signup'].includes(currentPath())) return go('/');
  if (currentPath() === '/replay') return go('/proof');
  if (!shell) buildShell();
  shell.sidebar.classList.remove('open');
  const path = currentPath();
  const match = ROUTES.find(([re]) => re.test(path));
  shell.guide.onPage(path);
  const navPath = path.startsWith('/runs/') ? '/redteam' : '/' + (path.split('/')[1] ?? '');
  for (const a of shell.nav.querySelectorAll('a')) {
    if (a.dataset.path === navPath) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (!match) {
    shell.title.replaceChildren(h('b', 'Not found'));
    clear(shell.content).append(alertBox('warning', 'Page not found', h('a', { href: '#/' }, 'Go to the overview')));
    return;
  }
  const [re, page, title] = match;
  const group = NAV.find(g => g.items.some(i => i.path === navPath))?.group;
  shell.title.replaceChildren(
    h('span.grp', 'Workspace'),
    ...(group && group !== 'Workspace' ? [h('span.sep', '/'), h('span.grp', group)] : []),
    h('span.sep', '/'), h('b', title));
  document.title = `${title} · BreakTheMachine`;
  clear(shell.content);
  try {
    await page({ el: shell.content, params: path.match(re).slice(1), meta: state.meta });
  } catch (err) {
    if (err.status !== 401) shell.content.append(alertBox('critical', 'Something went wrong', err.message));
  }
  shell.content.focus({ preventScroll: true });
}

function logout() {
  session.clear();
  shell = null;
  if (currentPath() === '/') route();
  else go('/');
}

// ---------- Sign in ----------
function authScreen(startMode = 'login') {
  shell = null;
  document.title = 'Sign in · BreakTheMachine';
  const email = h('input', { type: 'email', required: true, autocomplete: 'username', id: 'email' });
  const password = h('input', { type: 'password', required: true, minlength: 10, autocomplete: 'current-password', id: 'password' });
  const msg = h('div', { role: 'alert' });
  let mode = 'login';
  const submit = h('button.btn.block', { type: 'submit' }, 'Sign in');
  const switchBtn = h('button.btn.ghost.block', { type: 'button' }, 'New here? Create an account');
  const heading = h('h2', 'Sign in');
  const sub = h('p.muted.mt-s', 'Welcome back. Sign in to your workspace.');
  switchBtn.addEventListener('click', () => {
    mode = mode === 'login' ? 'register' : 'login';
    heading.textContent = mode === 'login' ? 'Sign in' : 'Create your account';
    sub.textContent = mode === 'login' ? 'Welcome back. Sign in to your workspace.' : 'Start testing AI output in under a minute.';
    submit.textContent = mode === 'login' ? 'Sign in' : 'Create account';
    switchBtn.textContent = mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in';
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    msg.replaceChildren();
  });
  if (startMode === 'register') switchBtn.click();
  const form = h('form', { novalidate: false },
    heading, sub,
    h('div.stack.mt', { style: { gap: '14px' } },
      h('label.field', { for: 'email' }, 'Email', email),
      h('label.field', { for: 'password' }, 'Password', h('span.hint', 'At least 10 characters'), password),
      msg, submit, switchBtn)
  );
  form.addEventListener('submit', async e => {
    e.preventDefault();
    msg.replaceChildren();
    busy(submit, true, mode === 'login' ? 'Signing in…' : 'Creating account…');
    try {
      const body = { email: email.value.trim(), password: password.value };
      if (mode === 'register') await api('/auth/register', { method: 'POST', body });
      const { token } = await api('/auth/login', { method: 'POST', body });
      session.set(token, body.email.toLowerCase());
      if (mode === 'register') toast('Account created. Welcome!');
      await loadMeta().catch(() => {});
      if (['/signin', '/signup'].includes(currentPath())) go('/');
      else route();
    } catch (err) {
      busy(submit, false);
      msg.replaceChildren(alertBox('critical', null, err.message));
    }
  });

  const point = (ico, title, text) => h('li', icon(ico), h('div', h('b', title), text));
  const prow = (sev, title, where) => h('div.prow', h(`span.badge.${sev === 'Critical' ? 'critical' : sev === 'High' ? 'serious' : 'warning'}`, sev), h('div', h('div', title), h('code', where)), h('span.badge.good', icon('check'), 'Fix verified'));
  root.replaceChildren(
    h('div.auth',
      h('section.auth-form',
        h('div.row', h('a.row', { href: '#/', style: { textDecoration: 'none', color: 'inherit' } }, h('div.brand-mark', icon('logo')), h('div.brand-name', 'BreakTheMachine')),
          h('a.back', { href: '#/', style: { marginLeft: 'auto' } }, icon('arrow'), 'Back to home')),
        h('div.box', form),
        h('p.legal', 'Checks and code are deleted automatically after 7 days. Nothing is sent to an AI model until you press run.')),
      h('section.auth-hero',
        h('div', h('div.eyebrow', 'AI assurance for teams shipping GenAI'),
          h('h1', 'Verify what AI says. Audit what AI writes. Measure where it breaks.'),
          h('p.lead.mt', 'Evidence-backed checks for AI answers, an autonomous security agent for AI-generated code, and reproducible red-team benchmarks for the models you deploy.')),
        h('div.preview',
          h('div.bar', h('i'), h('i'), h('i'), h('span', { style: { marginLeft: '8px' } }, 'Example report · payments-api')),
          prow('Critical', 'SQL built from user input', 'src/routes/search.js:18'),
          prow('High', 'Route returns user data without authentication', 'src/routes/users.js:5'),
          prow('Medium', 'Session token from Math.random()', 'src/auth/login.js:13')),
        h('ul',
          point('shieldCheck', 'Grounded verification', 'Every claim checked against Wikipedia or your own documents, with the passage cited.'),
          point('code', 'Security agent', 'Traces user input to dangerous calls and proposes patches that are re-scanned.'),
          point('target', 'Red-team suites', 'Ten seeded suites across reasoning, safety, injection, bias, Indian languages and cultural nuance.'),
          point('flask', 'Reproducible numbers', '95% confidence intervals, dataset fingerprints and offline replay.'))
      )
    )
  );
}

setUnauthorizedHandler(() => {
  toast('Your session expired. Please sign in again.', 'error');
  route();
});
window.addEventListener('hashchange', route);
loadMeta().catch(() => {}).finally(route);
