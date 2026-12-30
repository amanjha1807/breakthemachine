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
      h('div.kicker', t('AI you can check · English, हिन्दी, Hinglish')),
      h('h1', t("Don't trust AI. "), h('em', t('Test it.'))),
      h('p.lead', t('AI sounds sure even when it\'s wrong. BreakTheMachine checks its facts, scans the code it writes, and shows you where it slips up, in English, Hindi and Hinglish.')),
      h('div.ctas',
        h('a.pill.saffron.lg', { href: '#/signup' }, t('Start for free'), icon('chevron')),
        h('a.pill.ghost', { href: '#how', onclick: jump('how') }, t('See how it works'), icon('arrow'))),
      h('div.facts', h('span', t('Works with free and open models')), h('span', t('Nothing is sent until you press run')), h('span', t('Anyone can recheck the results')))),
    h('div.wrap', h('div.l-shot', h('div.l-win',
      h('div.bar', h('i'), h('i'), h('i'), h('span', { style: { marginLeft: '8px' } }, t('BreakTheMachine · workspace')), h('span.tag', t('Example'))),
      h('div.grid2',
        h('div.l-pane',
          h('h4', t('Hallucination check')),
          h('div.sub', t('4 claims · checked with Wikipedia and your documents')),
          claim(t('Supported'), 'ok', t('Shah Jahan had the Taj Mahal built.'), 'Wikipedia · Taj Mahal'),
          claim(t('Contradicted'), 'bad', t('It was completed in 1532.'), t('It was 1653 · Wikipedia · Taj Mahal')),
          claim(t('Supported'), 'ok', t('Loans can run for up to 36 months.'), t('Your document · lending-policy.pdf · page 2')),
          claim(t('Not sure'), 'unk', t('It attracts 20 million visitors a year.'), t('We couldn\'t find this number anywhere'))),
        h('div.l-pane',
          h('h4', t('Security agent')),
          h('div.sub', t('payments-api · 12 files · 18 agent steps')),
          h('div.l-grade', h('b', { style: { background: '#dc2626' } }, 'F'), h('span.arrow', '→'), h('b', { style: { background: '#65a30d' } }, 'B'), h('span', { style: { fontSize: '12px', color: '#6d7282' } }, t('after 3 verified fixes'))),
          find(t('Critical'), 'bad', t('SQL built from user input'), 'search.js:18'),
          find(t('High'), 'unk', t('User data open without login'), 'users.js:5'),
          find(t('Fixed'), 'ok', t('Token from Math.random()'), 'login.js:13')))))));

  const mod = (n, ico, title, text) => h('div.l-mod.reveal', h('div.ico', icon(ico)), h('div.n', n), h('h3', title), h('p', text));
  const platform = h('section.l-sec', { id: 'platform' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', t('What you can do')), h('h2', t('Catch the mistake before your users do.')),
      h('p', t('Six tools to check what AI says, what it writes and how it behaves. Every result comes with proof.'))),
    h('div.l-mods',
      mod('01', 'shieldCheck', t('Hallucination detector'), t('Breaks an answer into claims and checks each one with Wikipedia or your own files. You see the exact lines it used.')),
      mod('02', 'link', t('Citation verifier'), t('Opens every link the AI gives. Finds the ones that don\'t exist, or don\'t say what the AI claims.')),
      mod('03', 'code', t('Security agent'), t('Give it code, a folder or a GitHub repo. It finds the security holes, writes the fixes and scans again to be sure.')),
      mod('04', 'target', t('Red-team tests'), t('Ten ready-made tests: maths, reasoning, culture, trick questions, hidden instructions, safety and more. See what your model gets wrong.')),
      mod('05', 'scale', t('Bias & fairness'), t('Two identical applications, two different names. Does the AI treat both people the same?')),
      mod('06', 'bars', t('Model comparison'), t('Ask several models the same questions and see which one does best.')))));

  const step = (n, title, text) => h('div.l-step.reveal', h('div.n', t`Step ${n}`), h('h3', title), h('p', text));
  const how = h('section.l-sec.alt', { id: 'how' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', t('How it works')), h('h2', t('From "sounds right" to "I know it\'s right".'))),
    h('div.l-steps',
      step(1, t('Add what you want to check'), t('Paste an AI answer, upload code, link a GitHub repo or choose a model.')),
      step(2, t('We look for proof'), t('Claims are matched with trusted sources. Code is scanned but never run.')),
      step(3, t('We make it sweat'), t('Tricky maths, false facts, hidden instructions, Hindi questions. We see what trips the model up.')),
      step(4, t('You get the proof'), t('Every result shows where it came from, and anyone can run it again to check.')))));

  const li = text => h('li', icon('check'), h('span', text));
  const card = (dark, ico, who, title, items) => h(`div.l-card${dark ? '.dark' : ''}.reveal`, h('div.ico', icon(ico)), h('div.who', who), h('h3', title), h('ul', items.map(li)));
  const who = h('section.l-sec', { id: 'who' }, h('div.wrap',
    h('div.l-head.reveal', h('div.kicker', t('Who it is for')), h('h2', t('For everyone who can\'t afford a wrong answer.'))),
    h('div.l-aud',
      card(true, 'languages', t('Students & citizens'), t('Got an answer from AI? Check if it\'s true, in your own language.'), [t('Ask in English, हिन्दी or Hinglish'), t('Checks Hindi Wikipedia too'), t('Results in simple words'), t('Works with a keyboard and screen reader')]),
      card(false, 'code', t('Developers'), t('Let AI write the code. Don\'t let it ship the bugs.'), [t('Paste code, upload files or use a GitHub link'), t('Fixes written for you, then scanned again'), t('Apply all fixes with one .patch file')]),
      card(false, 'flask', t('AI teams'), t('Find your model\'s weak spots before your users do.'), [t('Ten tests you can repeat any time'), t('Bias checks backed by real statistics'), t('Recheck any result offline')]))));

  const num = (b, text) => h('div.l-num.reveal', h('b', b), h('span', text));
  const proof = h('section.l-band', { id: 'proof' }, h('div.wrap', h('div.l-nums',
    num('10', t('ready-made tests for your AI')),
    num('3', t('languages: English, Hindi, Hinglish')),
    num('95%', t('confidence range shown with every rate')),
    num('₹0', t('to run with free or local models')))));

  const cta = h('section.l-cta', h('div.wrap.reveal',
    h('h2', t('So, how good is your AI?')),
    h('p', t('Create a free account and find out in under a minute.')),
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
      link('platform', t('What it does')), link('how', t('How it works')), link('who', t('Who it is for')), link('proof', t('Proof')),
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
      h('div.kicker', t('Don\'t take our word for it')),
      h('h1', t('Verify a replay file')),
      h('p.lead', t('Got a replay file from someone? Upload it here. We build the same questions again, mark the saved answers again and compare the numbers. If anything was changed, you\'ll see MISMATCH. No account needed, no AI is called and nothing is saved.')),
      replayVerifier(),
      h('p.small.muted.mt', t('Prefer the command line? Clone the repository, put the files in api/runs/ and run npm run reproduce.')))));
  window.scrollTo(0, 0);
}
