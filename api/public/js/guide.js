import { lang as siteLanguage, t, ts } from './i18n.js';
import { api } from './api.js';
import { h, icon, toast, alertBox, statusBadge } from './dom.js';
import { richText } from './richtext.js';
import { go, loadMeta, pageName } from './app.js';
import { connectForm } from './connectForm.js';

// The AI guide: one chat, shown on its own page and in a panel on every other page.

// The guide replies in the language of the question, which the server finds out. The
// choice in the box follows it. It sets the texts around the chat, and decides when
// a message does not show a language, as in "ok".
const LANGS = [['en', t('English')], ['hi', 'हिंदी'], ['hinglish', t('Hinglish')]];
const TEXT = {
  en: {
    hello: 'Hello! I am the AI guide. Ask me anything about BreakTheMachine, or tell me which test to run. I always ask for your approval before a test starts.',
    box: 'Ask a question, or say "Run the maths test"', note: 'Your messages go to the AI model chosen above. It can make mistakes, so open the source when it matters.',
    clear: 'New chat', thinking: 'Thinking…', slow: 'Still working. Free AI plans allow few requests a minute, so this can take a while…',
    all: 'See every answer', open: 'Open the run', source: 'Source', did: 'What I did', page: name => `Open ${name}`,
    askMore: (test, model) => `How can I improve the ${test} score of ${model}?`,
  },
  hi: {
    hello: 'नमस्ते! मैं AI guide हूँ। BreakTheMachine के बारे में कुछ भी पूछें, या बताएँ कि कौन सा टेस्ट चलाना है। टेस्ट शुरू करने से पहले मैं हमेशा आपकी मंज़ूरी लूँगा।',
    box: 'सवाल पूछें, या लिखें "Maths टेस्ट चलाओ"', note: 'आपके मैसेज ऊपर चुने गए AI मॉडल को जाते हैं। उससे ग़लती हो सकती है, इसलिए ज़रूरी बात के लिए source खोलकर देखें।',
    clear: 'नई चैट', thinking: 'सोच रहा हूँ…', slow: 'काम चल रहा है। Free AI plan में एक मिनट में कम requests मिलती हैं, इसलिए थोड़ा समय लग सकता है…',
    all: 'सभी जवाब देखें', open: 'रन खोलें', source: 'स्रोत (अंग्रेज़ी में)', did: 'मैंने क्या किया', page: name => `${name} खोलें`,
    askMore: (test, model) => `${model} का ${test} स्कोर कैसे बेहतर करूँ?`,
  },
  hinglish: {
    hello: 'Namaste! Main AI guide hoon. BreakTheMachine ke baare mein kuch bhi poochein, ya bataiye ki kaun sa test chalana hai. Test start karne se pehle main hamesha aapka approval lunga.',
    box: 'Sawaal poochein, ya likhein "Maths test chalao"', note: 'Aapke messages upar chune gaye AI model ko jaate hain. Usse galti ho sakti hai, isliye zaroori baat ke liye source khol kar dekhein.',
    clear: 'New chat', thinking: 'Soch raha hoon…', slow: 'Kaam chal raha hai. Free AI plan mein ek minute mein kam requests milti hain, isliye thoda time lag sakta hai…',
    all: 'Sabhi jawab dekhein', open: 'Run kholein', source: 'Source (English mein)', did: 'Maine kya kiya', page: name => `${name} kholein`,
    askMore: (test, model) => `${model} ka ${test} score kaise improve karu?`,
  },
};
const LANG_KEY = 'btm.guideLang';
const MODEL_KEY = 'btm.guideModel';

export function guideChat() {
  let sending = false;
  let examples = {};
  let timer;
  const cards = new Map(); // run id -> elements of its card
  const log = h('div.guide-log', { role: 'log', 'aria-live': 'polite', 'aria-label': t('Conversation'), tabindex: '0' });
  const box = h('textarea.guide-box', { rows: 1, maxlength: 1000, 'aria-label': t('Message to the guide') });
  const sendBtn = h('button.btn', { type: 'submit', 'aria-label': t('Send') }, icon('arrow'));
  const model = h('select', { 'aria-label': t('AI model that answers'), title: t('AI model that answers') });
  const language = h('select', { 'aria-label': t('Language of the chat'), title: t('Language of the chat') }, LANGS.map(([id, name]) => h('option', { value: id }, name)));
  const savedLang = localStorage.getItem(LANG_KEY);
  language.value = Object.hasOwn(TEXT, savedLang ?? '') ? savedLang : siteLanguage;
  const its = () => TEXT[language.value];
  const clearBtn = h('button.btn.ghost.sm', { type: 'button' });
  const note = h('p.tiny.muted.guide-note');
  const form = h('form.guide-form', language, box, sendBtn);
  const el = h('div.guide', h('div.guide-tools', model, clearBtn), log, form, note);
  function setTexts() {
    box.placeholder = its().box;
    note.textContent = its().note;
    clearBtn.textContent = its().clear;
  }
  setTexts();
  function setLanguage(lang) {
    if (!Object.hasOwn(TEXT, lang ?? '')) return;
    language.value = lang;
    localStorage.setItem(LANG_KEY, lang);
    setTexts();
  }

  const toEnd = () => { log.scrollTop = log.scrollHeight; };
  const grow = () => { box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight + 2, 140)}px`; };

  // ---------- messages ----------
  // A section of the knowledge base. Its text is loaded when it is opened.
  function sourceItem(s) {
    const body = h('div');
    const d = h('details', h('summary', `${s.page}: ${s.title}`), body);
    d.addEventListener('toggle', async () => {
      if (!d.open || body.firstChild) return;
      body.replaceChildren(h('span.small.muted', t('Loading…')));
      try {
        body.replaceChildren(richText((await api(`/guide/sections/${s.id}`)).text));
      } catch (err) {
        body.replaceChildren(h('span.small.muted', err.message));
      }
    });
    return d;
  }

  function runCard(id, lang) {
    const card = h('div.guide-run', h('span.small.muted', t('Loading the run…')));
    cards.set(id, [...(cards.get(id) ?? []), { card, lang, done: false }]);
    return card;
  }
  function fillCard(card, r, lang) {
    const { lines, advice } = r.in[lang];
    card.replaceChildren(
      h('div.row', h('b', r.title), statusBadge(r.status)),
      h('div.small.muted', r.model),
      ...lines.map(l => h('p', l)),
      advice ? adviceBox(advice, r, lang) : null,
      h('a.small', { href: `#/runs/${r.id}` }, r.status === 'completed' ? TEXT[lang].all : TEXT[lang].open));
  }
  // What the developer can do about it. The button asks the AI for more.
  function adviceBox(a, r, lang) {
    if (!a.needed) return h('p.small.muted', a.notes[0]);
    return h('div.guide-advice', h('b', a.title), a.first ? h('p', a.first) : null, h('ul', a.tips.map(x => h('li', x))), a.notes.map(n => h('p.small.muted', n)),
      h('button.chip-btn', { type: 'button', onclick: () => send(TEXT[lang].askMore(r.title, r.model)) }, a.more));
  }
  // Keeps the cards up to date until every run in the chat has ended.
  async function followRuns() {
    clearTimeout(timer);
    const open = [...cards].filter(([, list]) => list.some(c => !c.done)).map(([id]) => id);
    if (!open.length || !el.isConnected) return;
    try {
      const { items } = await api(`/guide/runs?ids=${open.join(',')}`);
      const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
      const found = new Map(items.map(r => [r.id, r]));
      for (const id of open) {
        const r = found.get(id);
        for (const c of cards.get(id)) {
          if (r) fillCard(c.card, r, c.lang);
          else c.card.replaceChildren(h('span.small.muted', t('This run no longer exists.')));
          c.done = !r || ['completed', 'failed'].includes(r.status);
        }
      }
      if (atEnd) toEnd();
    } catch { /* try again below */ }
    timer = setTimeout(followRuns, 3000);
  }

  function bubble(m) {
    if (m.role === 'user') return h('div.guide-msg.me', h('div.guide-bubble.pre-wrap', m.text));
    const lang = Object.hasOwn(TEXT, m.lang ?? '') ? m.lang : language.value;
    const its = TEXT[lang];
    const pages = [...new Set((m.sources ?? []).map(s => s.link))].filter(p => p && pageName(p.slice(1))).slice(0, 2);
    return h('div.guide-msg',
      h('div.guide-bubble', richText(m.text),
        m.runs?.length ? h('div.guide-runs', m.runs.map(id => runCard(id, lang))) : null,
        pages.length ? h('div.row.mt-s', pages.map(p => h('a.btn.secondary.sm', { href: p }, its.page(pageName(p.slice(1)))))) : null,
        m.sources?.length ? h('details.guide-sources', h('summary', `${its.source}${m.sources.length > 1 ? `: ${m.sources.length}` : ''}`), m.sources.map(sourceItem)) : null,
        m.steps?.length ? h('details.guide-sources', h('summary', its.did), h('ol', m.steps.map(s => h('li', s)))) : null),
      m.options?.length ? h('div.guide-options', m.options.map(o => h('button.chip-btn', { type: 'button', onclick: () => send(o) }, o))) : null);
  }
  function add(m, isLast = true) {
    log.querySelectorAll('.guide-options').forEach(o => o.remove()); // only the last message offers replies
    log.append(bubble(m));
    if (m.role !== 'user' && isLast) placeConnect(m);
    toEnd();
  }

  // The form that connects a model, under the last message. It is moved, not made
  // again, when the person asks something in between, so what they typed stays.
  let connectBox = null;
  function placeConnect(m) {
    if (!m.connect) {
      connectBox?.remove();
      connectBox = null;
      return;
    }
    if (!connectBox) {
      const mine = h('div.guide-connect', h('span.small.muted', t('Loading the form…')));
      connectBox = mine;
      api('/models').then(({ allowLocal }) => {
        mine.replaceChildren(connectForm({ allowLocal, prefix: 'guide-m' }, connected).form);
        if (log.lastChild?.contains(mine)) log.lastChild.scrollIntoView({ block: 'start' });
      }).catch(err => mine.replaceChildren(alertBox('critical', null, err.message)));
    }
    log.lastChild.querySelector('.guide-bubble').after(connectBox);
  }
  async function connected(saved) {
    if (saved.warning) toast(ts(saved.warning), 'error');
    connectBox?.remove();
    connectBox = null;
    loadMeta().catch(() => {});
    loadModels().catch(() => {});
    while (sending) await new Promise(r => setTimeout(r, 300));
    await send(saved.label, saved.id); // goes on with the test that was waiting
  }
  function welcome() {
    log.replaceChildren(h('div.guide-msg',
      h('div.guide-bubble', richText(its().hello)),
      h('div.guide-options', (examples[language.value] ?? []).map(o => h('button.chip-btn', { type: 'button', onclick: () => send(o) }, o)))));
  }

  // ---------- sending ----------
  async function send(text, targetId) {
    const message = text.trim();
    if (!message || sending) return;
    sending = true;
    sendBtn.disabled = true;
    add({ role: 'user', text: message });
    const mine = log.lastChild;
    const wait = h('div.guide-msg', h('div.guide-bubble.row', h('span.spinner'), h('span.muted', its().thinking)));
    const slow = setTimeout(() => { wait.querySelector('.muted').textContent = its().slow; }, 12_000);
    log.append(wait);
    toEnd();
    try {
      const { message: answer } = await api('/guide/messages', { method: 'POST', body: { text: message, lang: language.value, ...(model.value ? { modelId: model.value } : {}), ...(targetId ? { targetId } : {}) } });
      wait.remove();
      add(answer);
      setLanguage(answer.lang);
      if (answer.runs?.length) {
        followRuns();
        window.dispatchEvent(new Event('btm:runs')); // the red-team lab updates its list
      }
    } catch (err) {
      wait.remove();
      mine.remove();
      if (!box.value) { box.value = message; grow(); }
      log.append(h('div.guide-msg', alertBox('critical', null, err.message)));
      toEnd();
    } finally {
      clearTimeout(slow);
      sending = false;
      sendBtn.disabled = false;
    }
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (sending) return;
    const text = box.value;
    box.value = '';
    grow();
    send(text);
    box.focus();
  });
  box.addEventListener('input', grow);
  box.addEventListener('keydown', e => {
    // isComposing: Enter also confirms a word in Hindi keyboards.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  model.addEventListener('change', () => sessionStorage.setItem(MODEL_KEY, model.value));
  language.addEventListener('change', () => {
    setLanguage(language.value);
    if (!log.querySelector('.guide-msg.me')) welcome();
    box.focus();
  });
  clearBtn.addEventListener('click', async () => {
    if (sending) return;
    try {
      await api('/guide', { method: 'DELETE' });
      cards.clear();
      placeConnect({});
      welcome();
      box.focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  async function loadModels() {
    const d = await api('/guide');
    examples = d.examples;
    const saved = sessionStorage.getItem(MODEL_KEY);
    model.replaceChildren(...(d.models.length ? d.models.map(m => h('option', { value: m.id }, `${ts(m.label)}${m.mine ? t(' · yours') : ''}`)) : [h('option', { value: '' }, t('Without AI'))]));
    model.value = d.models.some(m => m.id === saved) ? saved : d.modelId ?? '';
    return d;
  }
  async function load() {
    const d = await loadModels();
    cards.clear();
    welcome();
    if (d.messages.length) {
      log.replaceChildren();
      d.messages.forEach((m, i) => add(m, i === d.messages.length - 1));
      followRuns();
    }
  }
  return { el, load: () => load().catch(err => log.replaceChildren(alertBox('critical', null, err.message))), focus: () => box.focus() };
}

// ---------- The button and panel on every page ----------
export function guideLauncher() {
  let chat = null;
  const slot = h('div.guide-slot');
  const panel = h('aside.guide-panel', { 'aria-label': t('AI guide'), hidden: true },
    h('div.guide-head', icon('sparkle'), h('b', t('AI guide')), h('div.spacer'),
      h('button.icon-btn', { type: 'button', 'aria-label': t('Open the guide on its own page'), title: t('Full page'), onclick: () => go('/guide') }, icon('arrow')),
      h('button.icon-btn', { type: 'button', 'aria-label': t('Close the guide'), title: t('Close'), onclick: () => { close(); button.focus(); } }, icon('x'))),
    slot);
  const button = h('button.guide-launch', { type: 'button', 'aria-expanded': 'false', onclick: open }, icon('sparkle'), t('Ask the guide'));
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); button.focus(); } });
  const el = h('div.no-print', panel, button);

  function open() {
    chat = guideChat(); // loaded again each time, so it matches the guide's own page
    slot.replaceChildren(chat.el);
    panel.hidden = false;
    button.hidden = true;
    button.setAttribute('aria-expanded', 'true');
    chat.load().then(chat.focus);
  }
  function close() {
    panel.hidden = true;
    slot.replaceChildren();
    button.hidden = false;
    button.setAttribute('aria-expanded', 'false');
  }
  return {
    el,
    // The guide's own page already shows the chat.
    onPage(path) {
      el.hidden = path === '/guide';
      if (el.hidden) close();
    },
  };
}
