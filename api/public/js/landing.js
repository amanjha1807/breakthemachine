import { h, icon } from './dom.js';
import { replayVerifier } from './replay.js';

// Public home page for visitors who are not signed in.
// The preview window is an illustration of the product, labelled as an example.
export function landingPage(root) {
  document.title = "BreakTheMachine · Don't trust AI. Test it.";
  const nav = landingNav();

  const claim = (v, cls, text, note) => h('div.l-claim', h(`span.l-v.${cls}`, v), h('div', text, h('small', note)));
  const find = (sev, cls, text, where) => h('div.l-find', h(`span.l-v.${cls}`, sev), text, h('code', where));
  const hero = h('section.l-hero',
    h('div.wrap',
      h('div.kicker', 'AI assurance · English, हिन्दी, Hinglish'),
      h('h1', "Don't trust AI. ", h('em', 'Test it.')),
      h('p.lead', 'BreakTheMachine checks every claim an AI makes against real evidence, audits the code it writes with an autonomous security agent, and measures exactly where models fail — in the languages people actually use.'),
      h('div.ctas',
        h('a.pill.saffron.lg', { href: '#/signup' }, 'Start testing free', icon('chevron')),
        h('a.pill.ghost', { href: '#how', onclick: jump('how') }, 'See how it works', icon('arrow'))),
      h('div.facts', h('span', 'Free and open models supported'), h('span', 'Nothing sent until you press run'), h('span', 'Every number reproducible offline'))),
    h('div.wrap', h('div.l-shot', h('div.l-win',
      h('div.bar', h('i'), h('i'), h('i'), h('span', { style: { marginLeft: '8px' } }, 'BreakTheMachine · workspace'), h('span.tag', 'Example')),
      h('div.grid2',
        h('div.l-pane',
          h('h4', 'Hallucination check'),
          h('div.sub', '4 claims · English evidence · Wikipedia + your documents'),
          claim('Supported', 'ok', 'The Taj Mahal was commissioned by Shah Jahan.', 'Wikipedia · Taj Mahal'),
          claim('Contradicted', 'bad', 'It was completed in 1532.', 'Evidence says 1653 · Wikipedia · Taj Mahal'),
          claim('Supported', 'ok', 'Loan tenure is capped at 36 months.', 'Your document · lending-policy.pdf · page 2'),
          claim('Not verified', 'unk', 'It attracts 20 million visitors a year.', 'No source states this figure')),
        h('div.l-pane',
          h('h4', 'Security agent'),
          h('div.sub', 'payments-api · 12 files · 18 agent steps'),
          h('div.l-grade', h('b', { style: { background: '#dc2626' } }, 'F'), h('span.arrow', '→'), h('b', { style: { background: '#65a30d' } }, 'B'), h('span', { style: { fontSize: '12px', color: '#6d7282' } }, 'after 3 verified fixes')),
          find('Critical', 'bad', 'SQL built from user input', 'search.js:18'),
          find('High', 'unk', 'User data without login', 'users.js:5'),
          find('Fixed', 'ok', 'Token from Math.random()', 'login.js:13')))))));

  const mod = (n, ico, title, text) => h('div.l-mod.reveal', h('div.ico', icon(ico)), h('div.n', n), h('h3', title), h('p', text));
  const platform = h('section.l-sec', { id: 'platform' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', 'The platform'), h('h2', 'Six checks between your users and a wrong answer.'),
      h('p', 'Verify what AI says, audit what it writes, and attack the models you depend on — with evidence attached to every result.')),
    h('div.l-mods',
      mod('01', 'shieldCheck', 'Hallucination detector', 'Splits an answer into claims and grades each one against Wikipedia or your own files, quoting the exact passage.'),
      mod('02', 'link', 'Citation verifier', 'Opens every link the AI cites and catches sources that do not exist or do not say what was claimed.'),
      mod('03', 'code', 'Security agent', 'Audits pasted code, folders or GitHub repos. Traces user input to dangerous calls and writes patches that are re-scanned.'),
      mod('04', 'target', 'Automated red team', 'Ten seeded suites — maths, reasoning, cultural nuance, false premises, prompt injection, safety — graded by code, not by another AI.'),
      mod('05', 'scale', 'Bias & fairness', 'Identical loan and job applications that differ only in a name. Measures the gap with a proper statistical test.'),
      mod('06', 'bars', 'Model comparison', 'The same tests on several models side by side, with 95% confidence intervals so small samples cannot mislead.'))));

  const step = (n, title, text) => h('div.l-step.reveal', h('div.n', `Step ${n}`), h('h3', title), h('p', text));
  const how = h('section.l-sec.alt', { id: 'how' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', 'How it works'), h('h2', 'From "sounds right" to "proven right" in four steps.')),
    h('div.l-steps',
      step(1, 'Bring the output', 'Paste an AI answer, upload a folder, connect a GitHub repo or pick a model to attack.'),
      step(2, 'Ground it', 'Claims are matched to independent evidence. Code is mapped, scanned and traced. Nothing is executed.'),
      step(3, 'Break it', 'Seeded test suites push models with tricky maths, false premises, hidden instructions and Hindi questions.'),
      step(4, 'Prove it', 'Every result carries its source, its confidence interval and a fingerprint, so anyone can reproduce it.'))));

  const li = t => h('li', icon('check'), h('span', t));
  const card = (dark, ico, who, title, items) => h(`div.l-card${dark ? '.dark' : ''}.reveal`, h('div.ico', icon(ico)), h('div.who', who), h('h3', title), h('ul', items.map(li)));
  const who = h('section.l-sec', { id: 'who' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', 'Who it is for'), h('h2', 'Built for the people a wrong answer hurts most.')),
    h('div.l-aud',
      card(true, 'languages', 'Students & citizens', 'Check AI answers in the language you think in.', ['English, हिन्दी and Hinglish input', 'Hindi Wikipedia as evidence', 'Plain-language verdicts in both languages', 'Works with a keyboard and screen reader']),
      card(false, 'code', 'Developers', 'Ship AI-written code without shipping its bugs.', ['Paste, upload or import from GitHub', 'Agent-written patches, re-scanned', 'Download one .patch for git apply']),
      card(false, 'flask', 'AI teams', 'Know where your model breaks before users do.', ['Seeded, repeatable red-team suites', 'Bias tests with real statistics', 'Offline replay of every number']))));

  const num = (b, t) => h('div.l-num.reveal', h('b', b), h('span', t));
  const proof = h('section.l-band', { id: 'proof' }, h('div.wrap', h('div.l-nums',
    num('9', 'seeded red-team suites, graded by code'),
    num('3', 'languages: English, Hindi, Hinglish'),
    num('95%', 'confidence interval on every rate'),
    num('₹0', 'to run with free or local models'))));

  const cta = h('section.l-cta', h('div.wrap.reveal',
    h('h2', 'Put your AI to the test.'),
    h('p', 'Create a free workspace and run your first check in under a minute.'),
    h('div', { style: { display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' } },
      h('a.pill.dark.lg', { href: '#/signup' }, 'Create free account', icon('chevron')),
      h('a.pill.lg', { href: '#/signin', style: { background: '#fff', color: 'var(--ink)', border: '1px solid var(--border)' } }, 'Sign in'))));

  const foot = h('footer.l-foot', h('div.wrap',
    h('span', '© 2026 BreakTheMachine'),
    h('span', 'Problem Statement 3 · Human-Centered AI: Solving for Scale, Solving for All'),
    h('span', { style: { marginLeft: 'auto' } }, h('a', { href: '#/signin' }, 'Sign in'))));

  const page = h('div.landing', nav, hero, platform, how, who, proof, cta, foot);
  root.replaceChildren(page);
  window.scrollTo(0, 0);

  // Fade sections in as they scroll into view.
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { threshold: 0.12 }) : null;
  page.querySelectorAll('.reveal').forEach(el => (io ? io.observe(el) : el.classList.add('in')));
}

// In-page links without changing the hash route.
const jump = id => e => {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function landingNav(home = true) {
  const link = (id, label) => h('a', home ? { href: `#${id}`, onclick: jump(id) } : { href: '#/' }, label);
  return h('header.lnav', h('div.lnav-in',
    h('a.brand', { href: '#/', style: { border: 'none', margin: 0, padding: 0 } }, h('div.brand-mark', icon('logo')), h('div.brand-name', 'BreakTheMachine')),
    h('nav.lnav-links', { 'aria-label': 'Sections' },
      link('platform', 'Platform'), link('how', 'How it works'), link('who', 'Who it is for'), link('proof', 'Proof'),
      h('a', { href: '#/replay' }, 'Verify a run')),
    h('div.spacer'),
    h('a.signin', { href: '#/signin' }, 'Sign in'),
    h('a.pill.light', { href: '#/signup' }, 'Get started', icon('chevron'))));
}

// Public page so judges can check a replay file without an account.
export function replayPage(root) {
  document.title = 'Verify a replay file · BreakTheMachine';
  root.replaceChildren(h('div.landing', { style: { minHeight: '100vh' } },
    h('div.pub-top', landingNav(false)),
    h('main.pub-verify',
      h('div.kicker', 'Reproducible proof'),
      h('h1', 'Verify a replay file'),
      h('p.lead', 'Every red-team result can be exported as a replay file. Upload one here: we rebuild every question from its seed, confirm the dataset fingerprint and re-grade the stored answers with the same code. If any answer or number was edited, you will see MISMATCH. No account, no AI model call, nothing stored.'),
      replayVerifier(),
      h('p.small.muted.mt', 'Prefer the command line? Clone the repository, put the files in api/runs/ and run npm run reproduce.'))));
  window.scrollTo(0, 0);
}
