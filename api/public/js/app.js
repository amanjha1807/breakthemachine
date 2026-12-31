import { lang, LANGUAGES, restoreForm, setLanguage, t } from './i18n.js';
import { api, session, setUnauthorizedHandler } from './api.js';
import { h, icon, clear, toast, busy, alertBox } from './dom.js';
import { overviewPage } from './pages/overview.js';
import { verifyPage } from './pages/verify.js';
import { citationsPage } from './pages/citations.js';
import { codePage } from './pages/code.js';
import { redteamPage, runPage } from './pages/redteam.js';
import { dashboardPage } from './pages/dashboard.js';
import { comparePage } from './pages/compare.js';
import { proofPage } from './pages/proof.js';
import { ratesPage } from './pages/rates.js';
import { modelsPage } from './pages/models.js';
import { settingsPage } from './pages/settings.js';
import { knowledgePage } from './pages/knowledge.js';
import { guidePage } from './pages/guide.js';
import { guideLauncher } from './guide.js';
import { initCommandPalette, openPalette } from './cmdk.js';
import { landingPage, replayPage } from './landing.js';
import { languageSwitch } from './languageSwitch.js';

const root = document.getElementById('root');
export const state = { meta: null };

const NAV = [
  { group: t('Workspace'), items: [{ path: '/', label: t('Overview'), hi: 'सारांश', icon: 'home' }, { path: '/guide', label: t('AI guide'), hi: 'मार्गदर्शक', icon: 'help' }] },
  {
    group: t('Verify'),
    items: [
      { path: '/verify', label: t('Hallucination check'), hi: 'तथ्य जाँच', icon: 'shieldCheck' },
      { path: '/knowledge', label: t('Knowledge base'), hi: 'दस्तावेज़', icon: 'database' },
      { path: '/citations', label: t('Citation check'), hi: 'स्रोत जाँच', icon: 'link' },
      { path: '/code', label: t('Code security audit'), hi: 'कोड जाँच', icon: 'code' },
    ],
  },
  {
    group: t('Attack'),
    items: [
      { path: '/models', label: t('Connect your LLM'), hi: 'अपना मॉडल जोड़ें', icon: 'sparkle' },
      { path: '/dashboard', label: t('Model dashboard'), hi: 'मॉडल डैशबोर्ड', icon: 'gauge' },
      { path: '/redteam', label: t('Red-team lab'), hi: 'परीक्षण', icon: 'target' },
      { path: '/bias', label: t('Bias & fairness'), hi: 'निष्पक्षता', icon: 'scale' },
      { path: '/compare', label: t('Model comparison'), hi: 'तुलना', icon: 'bars' },
    ],
  },
  {
    group: t('Proof'),
    items: [
      { path: '/rates', label: t('Catch rate & break rate'), hi: 'पकड़ और ग़लती', icon: 'gauge' },
      { path: '/proof', label: t('Benchmarks'), hi: 'प्रमाण', icon: 'flask' },
      { path: '/settings', label: t('Settings'), hi: 'सेटिंग', icon: 'cog' },
    ],
  },
];

// The menu name of a page, or undefined if there is no such page.
export const pageName = path => NAV.flatMap(g => g.items).find(i => i.path === path)?.label;

const ROUTES = [
  [/^\/$/, overviewPage, t('Overview')],
  [/^\/guide$/, guidePage, t('AI guide')],
  [/^\/verify(?:\/([a-f0-9]{24}))?$/, verifyPage, t('Hallucination check')],
  [/^\/knowledge$/, knowledgePage, t('Knowledge base')],
  [/^\/citations$/, citationsPage, t('Citation check')],
  [/^\/code(?:\/([a-f0-9]{24}))?$/, codePage, t('Code security audit')],
  [/^\/models$/, modelsPage, t('Connect your LLM')],
  [/^\/dashboard$/, dashboardPage, t('Model dashboard')],
  [/^\/redteam$/, ctx => redteamPage(ctx, 'all'), t('Red-team lab')],
  [/^\/bias$/, ctx => redteamPage(ctx, 'bias'), t('Bias & fairness')],
  [/^\/runs\/([a-f0-9]{24})$/, runPage, t('Red-team run')],
  [/^\/compare$/, comparePage, t('Model comparison')],
  [/^\/rates(?:\/([a-f0-9]{24}))?$/, ratesPage, t('Catch rate & break rate')],
  [/^\/proof$/, proofPage, t('Benchmarks & proof')],
  [/^\/settings$/, settingsPage, t('Setup & privacy')],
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
  const nav = h('nav.nav', { 'aria-label': t('Main') },
    NAV.map(g =>
      h('div.nav-group', h('div.nav-label', g.group),
        g.items.map(i => h('a', { href: `#${i.path}`, dataset: { path: i.path } }, icon(i.icon), h('span', i.label)))
      )
    )
  );
  const sidebar = h('aside.sidebar',
    h('a.brand', { href: '#/' }, h('div.brand-mark', icon('logo')), h('div', h('div.brand-name', 'BreakTheMachine'), h('div.brand-sub', t('Check AI before you trust it')))),
    nav,
    h('div.sidebar-foot',
      h('div.user', h('span.avatar', (session.email ?? '?').slice(0, 1).toUpperCase()), h('span', session.email ?? '')),
      h('button.icon-btn', { 'aria-label': t('Sign out'), title: t('Sign out'), onclick: logout }, icon('logout'))
    )
  );
  const title = h('div.crumbs');
  const themeBtn = h('button.icon-btn.theme-btn', {
    'aria-label': t('Toggle dark mode'),
    title: t('Toggle dark mode'),
    onclick: () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      setTheme(next);
      themeBtn.replaceChildren(icon(next === 'dark' ? 'sun' : 'moon'));
    },
  }, icon(document.documentElement.getAttribute('data-theme') === 'dark' ? 'sun' : 'moon'));
  const status = h('div.row.top-status', { style: { gap: '6px' } });
  const menuBtn = h('button.btn.ghost.sm.menu-btn', { 'aria-label': t('Open menu'), onclick: () => sidebar.classList.toggle('open') }, icon('menu'));
  const content = h('main.content', { id: 'content', tabindex: '-1' });
  const cmdBtn = h('button.cmd-trigger', { type: 'button', onclick: () => openPalette(commands), 'aria-label': t('Open command palette') },
    icon('search'), h('span', t('Search or jump to…')), h('span.kbd', navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K'));
  const topbar = h('header.topbar', menuBtn, title, h('div.spacer'), cmdBtn, status, languageSwitch(), themeBtn);
  const guide = guideLauncher();
  root.replaceChildren(h('div.shell', sidebar, h('div.main', topbar, content), guide.el));
  shell = { guide, sidebar, nav, title, content, status };
  renderStatus();
}

function renderStatus() {
  const m = state.meta;
  if (!shell || !m) return;
  shell.status.replaceChildren(
    h(`a.badge${m.judge.configured ? '.good' : '.warning'}`, { href: '#/settings', style: { textDecoration: 'none' }, title: m.judge.model ?? t('Judge model not configured') },
      h('span.dot'), m.judge.configured ? t('Judge ready') : t('Judge not set')),
    h(`a.badge${m.targets.length ? '.good' : '.warning'}`, { href: '#/models', style: { textDecoration: 'none' } },
      h('span.dot'), m.targets.length ? t`${m.targets.length} model${m.targets.length > 1 ? 's' : ''} to test` : t('No test models'))
  );
}

// Everything the command palette can do.
function commands() {
  const pages = NAV.flatMap(g => g.items.map(i => ({ label: i.label, group: g.group, icon: i.icon, keywords: i.path, run: () => go(i.path) })));
  return [
    ...pages,
    { label: t('Check an AI answer'), group: t('Action'), icon: 'shieldCheck', keywords: 'verify hallucination new', run: () => go('/verify') },
    { label: t('Start AI agent code audit'), group: t('Action'), icon: 'sparkle', keywords: 'security agent code scan', run: () => go('/code') },
    { label: t('Upload a document'), group: t('Action'), icon: 'upload', keywords: 'rag knowledge pdf file', run: () => go('/knowledge') },
    { label: t('Run a red-team suite'), group: t('Action'), icon: 'target', keywords: 'attack test model', run: () => go('/redteam') },
    { label: t('Connect your own LLM'), group: t('Action'), icon: 'sparkle', keywords: 'add model api key ollama openai groq gemini', run: () => go('/models') },
    { label: t('Ask the AI guide'), group: t('Action'), icon: 'help', keywords: 'chat chatbot assistant help question', run: () => go('/guide') },
    { label: t('Compare models'), group: t('Action'), icon: 'bars', run: () => go('/compare') },
    { label: t('Toggle dark mode'), group: t('Preference'), icon: 'moon', keywords: 'theme light', run: () => document.querySelector('.theme-btn')?.click() },
    ...LANGUAGES.filter(l => l.id !== lang).map(l => ({ label: l.name, group: t('Language'), icon: 'languages', keywords: `language bhasha ${l.id} hindi english`, run: () => setLanguage(l.id) })),
    { label: t('Sign out'), group: t('Account'), icon: 'logout', run: () => logout() },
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
    shell.title.replaceChildren(h('b', t('Not found')));
    clear(shell.content).append(alertBox('warning', t('Page not found'), h('a', { href: '#/' }, t('Go to the overview'))));
    return;
  }
  const [re, page, title] = match;
  const group = NAV.find(g => g.items.some(i => i.path === navPath))?.group;
  shell.title.replaceChildren(
    h('span.grp', t('Workspace')),
    ...(group && group !== NAV[0].group ? [h('span.sep', '/'), h('span.grp', group)] : []),
    h('span.sep', '/'), h('b', title));
  document.title = t`${title} · BreakTheMachine`;
  clear(shell.content);
  try {
    await page({ el: shell.content, params: path.match(re).slice(1), meta: state.meta });
  } catch (err) {
    if (err.status !== 401) shell.content.append(alertBox('critical', t('Something went wrong'), err.message));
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
  document.title = t('Sign in · BreakTheMachine');
  const email = h('input', { type: 'email', required: true, autocomplete: 'username', id: 'email' });
  const password = h('input', { type: 'password', required: true, minlength: 10, autocomplete: 'current-password', id: 'password' });
  const msg = h('div', { role: 'alert' });
  let mode = 'login';
  const submit = h('button.btn.block', { type: 'submit' }, t('Sign in'));
  const switchBtn = h('button.btn.ghost.block', { type: 'button' }, t('New here? Create an account'));
  const heading = h('h2', t('Sign in'));
  const sub = h('p.muted.mt-s', t('Welcome back. Pick up where you left off.'));
  switchBtn.addEventListener('click', () => {
    mode = mode === 'login' ? 'register' : 'login';
    heading.textContent = mode === 'login' ? t('Sign in') : t('Create your account');
    sub.textContent = mode === 'login' ? t('Welcome back. Pick up where you left off.') : t('Your first check takes less than a minute.');
    submit.textContent = mode === 'login' ? t('Sign in') : t('Create account');
    switchBtn.textContent = mode === 'login' ? t('New here? Create an account') : t('Already have an account? Sign in');
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    msg.replaceChildren();
  });
  if (startMode === 'register') switchBtn.click();
  const form = h('form', { novalidate: false },
    heading, sub,
    h('div.stack.mt', { style: { gap: '14px' } },
      h('label.field', { for: 'email' }, t('Email'), email),
      h('label.field', { for: 'password' }, t('Password'), h('span.hint', t('At least 10 characters')), password),
      msg, submit, switchBtn)
  );
  form.addEventListener('submit', async e => {
    e.preventDefault();
    msg.replaceChildren();
    busy(submit, true, mode === 'login' ? t('Signing in…') : t('Creating account…'));
    try {
      const body = { email: email.value.trim(), password: password.value };
      if (mode === 'register') await api('/auth/register', { method: 'POST', body });
      const { token } = await api('/auth/login', { method: 'POST', body });
      session.set(token, body.email.toLowerCase());
      if (mode === 'register') toast(t('Account created. Welcome!'));
      await loadMeta().catch(() => {});
      if (['/signin', '/signup'].includes(currentPath())) go('/');
      else route();
    } catch (err) {
      busy(submit, false);
      msg.replaceChildren(alertBox('critical', null, err.message));
    }
  });

  const point = (ico, title, text) => h('li', icon(ico), h('div', h('b', title), text));
  const prow = (kind, sev, title, where) => h('div.prow', h(`span.badge.${kind}`, sev), h('div', h('div', title), h('code', where)), h('span.badge.good', icon('check'), t('Fix verified')));
  root.replaceChildren(
    h('div.auth',
      h('section.auth-form',
        h('div.row', h('a.row', { href: '#/', style: { textDecoration: 'none', color: 'inherit' } }, h('div.brand-mark', icon('logo')), h('div.brand-name', 'BreakTheMachine')),
          h('div.auth-tools', languageSwitch(), h('a.back', { href: '#/' }, icon('arrow'), t('Back to home')))),
        h('div.box', form),
        h('p.legal', t('Your checks and code are deleted after 7 days. Nothing goes to an AI model until you press run.'))),
      h('section.auth-hero',
        h('div', h('div.eyebrow', t('For teams building with AI')),
          h('h1', t('Is your AI right? Find out before your users do.')),
          h('p.lead.mt', t('Fact-check its answers, scan the code it writes, and see which questions trip it up.'))),
        h('div.preview',
          h('div.bar', h('i'), h('i'), h('i'), h('span', { style: { marginLeft: '8px' } }, t('Sample report · payments-api'))),
          prow('critical', t('Critical'), t('SQL built from user input'), 'src/routes/search.js:18'),
          prow('serious', t('High'), t('User data can be opened without signing in'), 'src/routes/users.js:5'),
          prow('warning', t('Medium'), t('Session token from Math.random()'), 'src/auth/login.js:13')),
        h('ul',
          point('shieldCheck', t('Answers with proof'), t('Every claim is checked against Wikipedia or your own files, and you see the exact lines.')),
          point('code', t('Security agent'), t('Finds where user input can do damage, writes a fix, then scans again to be sure.')),
          point('target', t('Ten tough tests'), t('Reasoning, safety, bias, hidden instructions, Indian languages and everyday Indian culture.')),
          point('flask', t('Results you can recheck'), t('Replay any result offline and get the same numbers.')))
      )
    )
  );
}

setUnauthorizedHandler(() => {
  toast(t('You\'ve been signed out. Please sign in again.'), 'error');
  route();
});
window.addEventListener('hashchange', route);
document.querySelector('.skip').textContent = t('Skip to content');
loadMeta().catch(() => {}).then(route).finally(restoreForm);
