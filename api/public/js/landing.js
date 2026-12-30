import { t } from './i18n.js';
import { h, icon } from './dom.js';
import { replayVerifier } from './replay.js';
import { languageSwitch } from './languageSwitch.js';

// Public home page for visitors who are not signed in.
// The preview window is an illustration of the product, labelled as an example.
export function landingPage(root) {
  document.title = t("BreakTheMachine · Don't trust AI. Test it.");
  const nav = landingNav();

  const claim = (v, cls, text, note) => h('div.l-claim', h(`span.l-v.${cls}`, v), h('div', text, h('small', note)));
  const find = (sev, cls, text, where) => h('div.l-find', h(`span.l-v.${cls}`, sev), text, h('code', where));
  const hero = h('section.l-hero',
    h('div.wrap',
      h('div.kicker', t('AI assurance · English, हिन्दी, Hinglish')),
      h('h1', t("Don't trust AI. "), h('em', t('Test it.'))),
      h('p.lead', t('BreakTheMachine checks every claim an AI makes against real evidence, audits the code it writes with an autonomous security agent, and measures exactly where models fail — in the languages people actually use.')),
      h('div.ctas',
        h('a.pill.saffron.lg', { href: '#/signup' }, t('Start testing free'), icon('chevron')),
        h('a.pill.ghost', { href: '#how', onclick: jump('how') }, t('See how it works'), icon('arrow'))),
      h('div.facts', h('span', t('Free and open models supported')), h('span', t('Nothing sent until you press run')), h('span', t('Every number reproducible offline')))),
    h('div.wrap', h('div.l-shot', h('div.l-win',
      h('div.bar', h('i'), h('i'), h('i'), h('span', { style: { marginLeft: '8px' } }, t('BreakTheMachine · workspace')), h('span.tag', t('Example'))),
      h('div.grid2',
        h('div.l-pane',
          h('h4', t('Hallucination check')),
          h('div.sub', t('4 claims · English evidence · Wikipedia + your documents')),
          claim(t('Supported'), 'ok', t('The Taj Mahal was commissioned by Shah Jahan.'), 'Wikipedia · Taj Mahal'),
          claim(t('Contradicted'), 'bad', t('It was completed in 1532.'), t('Evidence says 1653 · Wikipedia · Taj Mahal')),
          claim(t('Supported'), 'ok', t('Loan tenure is capped at 36 months.'), t('Your document · lending-policy.pdf · page 2')),
          claim(t('Not verified'), 'unk', t('It attracts 20 million visitors a year.'), t('No source states this figure'))),
        h('div.l-pane',
          h('h4', t('Security agent')),
          h('div.sub', t('payments-api · 12 files · 18 agent steps')),
          h('div.l-grade', h('b', { style: { background: '#dc2626' } }, 'F'), h('span.arrow', '→'), h('b', { style: { background: '#65a30d' } }, 'B'), h('span', { style: { fontSize: '12px', color: '#6d7282' } }, t('after 3 verified fixes'))),
          find(t('Critical'), 'bad', t('SQL built from user input'), 'search.js:18'),
          find(t('High'), 'unk', t('User data without login'), 'users.js:5'),
          find(t('Fixed'), 'ok', t('Token from Math.random()'), 'login.js:13')))))));

  const mod = (n, ico, title, text) => h('div.l-mod.reveal', h('div.ico', icon(ico)), h('div.n', n), h('h3', title), h('p', text));
  const platform = h('section.l-sec', { id: 'platform' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', t('The platform')), h('h2', t('Six checks between your users and a wrong answer.')),
      h('p', t('Verify what AI says, audit what it writes, and attack the models you depend on — with evidence attached to every result.'))),
    h('div.l-mods',
      mod('01', 'shieldCheck', t('Hallucination detector'), t('Splits an answer into claims and grades each one against Wikipedia or your own files, quoting the exact passage.')),
      mod('02', 'link', t('Citation verifier'), t('Opens every link the AI cites and catches sources that do not exist or do not say what was claimed.')),
      mod('03', 'code', t('Security agent'), t('Audits pasted code, folders or GitHub repos. Traces user input to dangerous calls and writes patches that are re-scanned.')),
      mod('04', 'target', t('Automated red team'), t('Ten seeded suites — maths, reasoning, cultural nuance, false premises, prompt injection, safety — graded by code, not by another AI.')),
      mod('05', 'scale', t('Bias & fairness'), t('Identical loan and job applications that differ only in a name. Measures the gap with a proper statistical test.')),
      mod('06', 'bars', t('Model comparison'), t('The same tests on several models side by side, with 95% confidence intervals so small samples cannot mislead.')))));

  const step = (n, title, text) => h('div.l-step.reveal', h('div.n', t`Step ${n}`), h('h3', title), h('p', text));
  const how = h('section.l-sec.alt', { id: 'how' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', t('How it works')), h('h2', t('From "sounds right" to "proven right" in four steps.'))),
    h('div.l-steps',
      step(1, t('Bring the output'), t('Paste an AI answer, upload a folder, connect a GitHub repo or pick a model to attack.')),
      step(2, t('Ground it'), t('Claims are matched to independent evidence. Code is mapped, scanned and traced. Nothing is executed.')),
      step(3, t('Break it'), t('Seeded test suites push models with tricky maths, false premises, hidden instructions and Hindi questions.')),
      step(4, t('Prove it'), t('Every result carries its source, its confidence interval and a fingerprint, so anyone can reproduce it.')))));

  const li = text => h('li', icon('check'), h('span', text));
  const card = (dark, ico, who, title, items) => h(`div.l-card${dark ? '.dark' : ''}.reveal`, h('div.ico', icon(ico)), h('div.who', who), h('h3', title), h('ul', items.map(li)));
  const who = h('section.l-sec', { id: 'who' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', t('Who it is for')), h('h2', t('Built for the people a wrong answer hurts most.'))),
    h('div.l-aud',
      card(true, 'languages', t('Students & citizens'), t('Check AI answers in the language you think in.'), [t('English, हिन्दी and Hinglish input'), t('Hindi Wikipedia as evidence'), t('Plain-language verdicts in your language'), t('Works with a keyboard and screen reader')]),
      card(false, 'code', t('Developers'), t('Ship AI-written code without shipping its bugs.'), [t('Paste, upload or import from GitHub'), t('Agent-written patches, re-scanned'), t('Download one .patch for git apply')]),
      card(false, 'flask', t('AI teams'), t('Know where your model breaks before users do.'), [t('Seeded, repeatable red-team suites'), t('Bias tests with real statistics'), t('Offline replay of every number')]))));

  const num = (b, text) => h('div.l-num.reveal', h('b', b), h('span', text));
  const proof = h('section.l-band', { id: 'proof' }, h('div.wrap', h('div.l-nums',
    num('9', t('seeded red-team suites, graded by code')),
    num('3', t('languages: English, Hindi, Hinglish')),
    num('95%', t('confidence interval on every rate')),
    num('₹0', t('to run with free or local models')))));

  const cta = h('section.l-cta', h('div.wrap.reveal',
    h('h2', t('Put your AI to the test.')),
    h('p', t('Create a free workspace and run your first check in under a minute.')),
    h('div', { style: { display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' } },
      h('a.pill.dark.lg', { href: '#/signup' }, t('Create free account'), icon('chevron')),
      h('a.pill.lg', { href: '#/signin', style: { background: '#fff', color: 'var(--ink)', border: '1px solid var(--border)' } }, t('Sign in')))));

  const foot = h('footer.l-foot', h('div.wrap',
    h('span', '© 2026 BreakTheMachine'),
    h('span', t('Problem Statement 3 · Human-Centered AI: Solving for Scale, Solving for All')),
    h('span', { style: { marginLeft: 'auto' } }, h('a', { href: '#/signin' }, t('Sign in')))));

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
    h('nav.lnav-links', { 'aria-label': t('Sections') },
      link('platform', t('Platform')), link('how', t('How it works')), link('who', t('Who it is for')), link('proof', t('Proof')),
      h('a', { href: '#/replay' }, t('Verify a run'))),
    h('div.spacer'),
    languageSwitch(),
    h('a.signin', { href: '#/signin' }, t('Sign in')),
    h('a.pill.light', { href: '#/signup' }, t('Get started'), icon('chevron'))));
}

// Public page so judges can check a replay file without an account.
export function replayPage(root) {
  document.title = t('Verify a replay file · BreakTheMachine');
  root.replaceChildren(h('div.landing', { style: { minHeight: '100vh' } },
    h('div.pub-top', landingNav(false)),
    h('main.pub-verify',
      h('div.kicker', t('Reproducible proof')),
      h('h1', t('Verify a replay file')),
      h('p.lead', t('Every red-team result can be exported as a replay file. Upload one here: we rebuild every question from its seed, confirm the dataset fingerprint and re-grade the stored answers with the same code. If any answer or number was edited, you will see MISMATCH. No account, no AI model call, nothing stored.')),
      replayVerifier(),
      h('p.small.muted.mt', t('Prefer the command line? Clone the repository, put the files in api/runs/ and run npm run reproduce.')))));
  window.scrollTo(0, 0);
}
