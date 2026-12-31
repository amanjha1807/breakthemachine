import { lang as siteLanguage, t, ts } from './i18n.js';
import { api } from './api.js';
import { h, icon, toast, alertBox, statusBadge } from './dom.js';
import { richText } from './richtext.js';
import { go, loadMeta, pageName } from './app.js';
import { giveCode } from './codeHandoff.js';
import { canListen, listen } from './speech.js';
import { connectForm } from './connectForm.js';

// The AI guide: one chat, shown on its own page and in a panel on every other page.

// The guide replies in the language of the question, which the server finds out. The
// choice in the box follows it. It sets the texts around the chat, and decides when
// a message does not show a language, as in "ok".
const LANGS = [['en', t('English')], ['hi', 'हिंदी'], ['hinglish', t('Hinglish')]];
const TEXT = {
  en: {
    hello: "Hi! I'm your AI guide. Ask me anything about BreakTheMachine, or tell me which test to run. I'll always check with you before I start one.",
    box: 'Ask a question, or say "Run the maths test"', note: 'Your messages go to the AI model chosen above. It can be wrong, so open the source when it matters.',
    mic: { speak: 'Speak instead of typing. Your browser turns the speech into text, and may send the sound to its own speech service.', stop: 'Stop listening', listening: 'Listening for English. For Hindi or Hinglish, change the language first.', blocked: 'The microphone is blocked. Allow it with the icon next to the web address, then try again.', nothing: "I didn't hear anything. Tap the microphone and speak again.", offline: "Your browser can't reach its speech service. Check your internet, or try Chrome or Edge.", nomic: 'No microphone found. Connect one and try again.', failed: "That didn't work. Please try again, or type your message.", none: "This browser can't turn speech into text. Try Chrome or Edge." },
    clear: 'New chat', thinking: 'Thinking…', slow: 'Hang on a little longer. Free AI plans are slow, so this can take a while…',
    all: 'See every answer', open: 'Open the run', source: 'Source', did: 'What I did', page: name => `Open ${name}`,
    askMore: (test, model) => `How can I improve the ${test} score of ${model}?`,
  },
  hi: {
    hello: 'नमस्ते! मैं आपका AI गाइड हूँ। BreakTheMachine के बारे में जो पूछना हो पूछें, या बताएँ कौन सा टेस्ट चलाना है। शुरू करने से पहले मैं आपसे ज़रूर पूछूँगा।',
    box: 'सवाल पूछें, या लिखें "Maths टेस्ट चलाओ"', note: 'आपके मैसेज ऊपर चुने AI मॉडल को जाते हैं। वह ग़लत भी हो सकता है, इसलिए ज़रूरी बात हो तो सोर्स खोलकर देख लें।',
    mic: { speak: 'लिखने की जगह बोलें। आपका ब्राउज़र आवाज़ को टेक्स्ट में बदलता है, और इसके लिए आवाज़ अपनी स्पीच सर्विस को भेज सकता है।', stop: 'सुनना बंद करें', listening: 'सुन रहा हूँ, हिंदी में बोलें। English में बोलना हो तो पहले भाषा बदल लें।', blocked: 'माइक बंद है। वेब एड्रेस के पास वाले आइकन से उसे चालू करें, फिर दोबारा बोलें।', nothing: 'कुछ सुनाई नहीं दिया। माइक दबाकर फिर से बोलें।', offline: 'ब्राउज़र की स्पीच सर्विस नहीं मिल रही। इंटरनेट देखें, या Chrome या Edge में खोलें।', nomic: 'कोई माइक नहीं मिला। माइक लगाकर फिर कोशिश करें।', failed: 'बात नहीं बनी। फिर से बोलें, या लिखकर भेजें।', none: 'यह ब्राउज़र आवाज़ को टेक्स्ट में नहीं बदल सकता। Chrome या Edge में खोलें।' },
    clear: 'नई चैट', thinking: 'सोच रहा हूँ…', slow: 'बस थोड़ा और रुकें। मुफ़्त AI प्लान धीरे चलता है, इसलिए समय लग रहा है…',
    all: 'सभी जवाब देखें', open: 'रन खोलें', source: 'सोर्स (अंग्रेज़ी में)', did: 'मैंने क्या किया', page: name => `${name} खोलें`,
    askMore: (test, model) => `${model} का ${test} स्कोर कैसे बेहतर करूँ?`,
  },
  hinglish: {
    hello: 'Namaste! Main aapka AI guide hoon. BreakTheMachine ke baare mein jo poochna ho poochein, ya bataiye kaun sa test chalana hai. Start karne se pehle main aapse zaroor poochunga.',
    box: 'Sawaal poochein, ya likhein "Maths test chalao"', note: 'Aapke messages upar chune AI model ko jaate hain. Woh galat bhi ho sakta hai, isliye zaroori baat ho to source kholkar dekh lein.',
    mic: { speak: 'Likhne ki jagah bolein. Aapka browser aawaz ko text mein badalta hai, aur iske liye aawaz apni speech service ko bhej sakta hai.', stop: 'Sunna band karein', listening: 'Sun raha hoon, Hinglish mein bolein. Sirf English bolni ho to pehle language badal lein.', blocked: 'Mic band hai. Web address ke paas wale icon se use allow karein, phir dobara bolein.', nothing: 'Kuch sunai nahi diya. Mic dabakar phir se bolein.', offline: 'Browser ki speech service nahi mil rahi. Internet dekhein, ya Chrome ya Edge mein kholein.', nomic: 'Koi mic nahi mila. Mic lagakar phir try karein.', failed: 'Baat nahi bani. Phir se bolein, ya likhkar bhejein.', none: 'Yeh browser aawaz ko text mein nahi badal sakta. Chrome ya Edge mein kholein.' },
    clear: 'New chat', thinking: 'Soch raha hoon…', slow: 'Bas thoda aur rukein. Free AI plan slow hota hai, isliye time lag raha hai…',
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
  let ear = null; // the microphone while it listens
  const cards = new Map(); // run id -> elements of its card
  const log = h('div.guide-log', { role: 'log', 'aria-live': 'polite', 'aria-label': t('Conversation'), tabindex: '0' });
  const box = h('textarea.guide-box', { rows: 1, maxlength: 20000, 'aria-label': t('Message to the guide') });
  const sendBtn = h('button.btn', { type: 'submit', 'aria-label': t('Send') }, icon('arrow'));
  const model = h('select', { 'aria-label': t('AI model that answers'), title: t('AI model that answers') });
  const language = h('select', { 'aria-label': t('Language of the chat'), title: t('Language of the chat') }, LANGS.map(([id, name]) => h('option', { value: id }, name)));
  const savedLang = localStorage.getItem(LANG_KEY);
  language.value = Object.hasOwn(TEXT, savedLang ?? '') ? savedLang : siteLanguage;
  const its = () => TEXT[language.value];
  const clearBtn = h('button.btn.ghost.sm', { type: 'button' });
  const note = h('p.tiny.muted.guide-note');
  const micBtn = h('button.btn.secondary.guide-mic', { type: 'button', 'aria-pressed': 'false' }, icon('mic'));
  const heard = h('p.small.guide-heard', { role: 'status' });
  const form = h('form.guide-form', language, box, micBtn, sendBtn);
  const el = h('div.guide', h('div.guide-tools', model, clearBtn), log, heard, form, note);
  function setTexts() {
    box.placeholder = its().box;
    note.textContent = its().note;
    clearBtn.textContent = its().clear;
    showMic();
  }
  setTexts();
  // ---------- microphone ----------
  // The words go into the box, so the person can correct them before sending.
  function showMic() {
    const label = ear ? its().mic.stop : its().mic.speak;
    micBtn.title = label;
    micBtn.setAttribute('aria-label', label);
    micBtn.setAttribute('aria-pressed', String(Boolean(ear)));
    micBtn.classList.toggle('on', Boolean(ear));
  }
  function deaf() {
    ear?.cancel();
    ear = null;
    heard.textContent = '';
    showMic();
  }
  micBtn.addEventListener('click', () => {
    if (ear) return ear.stop(); // the last words still arrive
    if (!canListen()) { heard.textContent = its().mic.none; return; }
    const before = box.value.trim();
    ear = listen({
      lang: language.value,
      onText(text) {
        if (!el.isConnected) return deaf();
        box.value = before ? `${before} ${text}` : text;
        grow();
        box.scrollTop = box.scrollHeight;
      },
      onEnd(problem) {
        ear = null;
        heard.textContent = problem ? its().mic[problem] : '';
        showMic();
        if (!problem && el.isConnected) box.focus();
      },
    });
    heard.textContent = its().mic.listening;
    showMic();
  });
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
      const { message: answer, open, code } = await api('/guide/messages', { method: 'POST', body: { text: message, lang: language.value, ...(model.value ? { modelId: model.value } : {}), ...(targetId ? { targetId } : {}) } });
      wait.remove();
      add(answer);
      setLanguage(answer.lang);
      if (open) {
        if (code) giveCode(code);
        go(open);
      }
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
    deaf();
    const text = box.value;
    box.value = '';
    grow();
    send(text);
    box.focus();
  });
  box.addEventListener('input', () => { deaf(); grow(); });
  box.addEventListener('keydown', e => {
    // isComposing: Enter also confirms a word in Hindi keyboards.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  model.addEventListener('change', () => sessionStorage.setItem(MODEL_KEY, model.value));
  language.addEventListener('change', () => {
    deaf();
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
  return { el, load: () => load().catch(err => log.replaceChildren(alertBox('critical', null, err.message))), focus: () => box.focus(), stop: deaf };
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
    chat?.stop();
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
