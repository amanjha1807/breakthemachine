import { api } from './api.js';
import { h, icon, toast, alertBox, statusBadge } from './dom.js';
import { richText } from './richtext.js';
import { go, loadMeta, pageName } from './app.js';
import { connectForm } from './connectForm.js';

// The AI guide: one chat, shown on its own page and in a panel on every other page.

const EXAMPLES = [
  'What is the Red-team lab?',
  'Which tests fit a customer support chatbot?',
  'How do I connect my own LLM?',
  'Run the reasoning test on my model',
  'Show my latest results',
];
const MODEL_KEY = 'btm.guideModel';

export function guideChat() {
  let sending = false;
  let timer;
  const cards = new Map(); // run id -> elements of its card
  const log = h('div.guide-log', { role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation', tabindex: '0' });
  const box = h('textarea.guide-box', { rows: 1, maxlength: 1000, 'aria-label': 'Message to the guide', placeholder: 'Ask a question, or say "Run the maths test"' });
  const sendBtn = h('button.btn', { type: 'submit', 'aria-label': 'Send' }, icon('arrow'));
  const model = h('select', { 'aria-label': 'AI model that answers', title: 'AI model that answers' });
  const clearBtn = h('button.btn.ghost.sm', { type: 'button' }, 'New chat');
  const form = h('form.guide-form', box, sendBtn);
  const el = h('div.guide', h('div.guide-tools', model, clearBtn), log, form,
    h('p.tiny.muted.guide-note', 'Your messages go to the AI model chosen above. It can make mistakes, so open the source when it matters.'));

  const toEnd = () => { log.scrollTop = log.scrollHeight; };
  const grow = () => { box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight + 2, 140)}px`; };

  // ---------- messages ----------
  // A section of the knowledge base. Its text is loaded when it is opened.
  function sourceItem(s) {
    const body = h('div');
    const d = h('details', h('summary', `${s.page}: ${s.title}`), body);
    d.addEventListener('toggle', async () => {
      if (!d.open || body.firstChild) return;
      body.replaceChildren(h('span.small.muted', 'Loading…'));
      try {
        body.replaceChildren(richText((await api(`/guide/sections/${s.id}`)).text));
      } catch (err) {
        body.replaceChildren(h('span.small.muted', err.message));
      }
    });
    return d;
  }

  function runCard(id) {
    const card = h('div.guide-run', h('span.small.muted', 'Loading the run…'));
    cards.set(id, [...(cards.get(id) ?? []), { card, done: false }]);
    return card;
  }
  function fillCard(card, r) {
    card.replaceChildren(
      h('div.row', h('b', r.title), statusBadge(r.status)),
      h('div.small.muted', r.model),
      ...r.lines.map(l => h('p', l)),
      h('a.small', { href: `#/runs/${r.id}` }, r.status === 'completed' ? 'See every answer' : 'Open the run'));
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
          if (r) fillCard(c.card, r);
          else c.card.replaceChildren(h('span.small.muted', 'This run no longer exists.'));
          c.done = !r || ['completed', 'failed'].includes(r.status);
        }
      }
      if (atEnd) toEnd();
    } catch { /* try again below */ }
    timer = setTimeout(followRuns, 3000);
  }

  function bubble(m) {
    if (m.role === 'user') return h('div.guide-msg.me', h('div.guide-bubble.pre-wrap', m.text));
    const pages = [...new Set((m.sources ?? []).map(s => s.link))].filter(p => p && pageName(p.slice(1))).slice(0, 2);
    return h('div.guide-msg',
      h('div.guide-bubble', richText(m.text),
        m.runs?.length ? h('div.guide-runs', m.runs.map(runCard)) : null,
        pages.length ? h('div.row.mt-s', pages.map(p => h('a.btn.secondary.sm', { href: p }, `Open ${pageName(p.slice(1))}`))) : null,
        m.sources?.length ? h('details.guide-sources', h('summary', m.sources.length === 1 ? 'Source' : `Sources (${m.sources.length})`), m.sources.map(sourceItem)) : null,
        m.steps?.length ? h('details.guide-sources', h('summary', 'What I did'), h('ol', m.steps.map(s => h('li', s)))) : null),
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
      const mine = h('div.guide-connect', h('span.small.muted', 'Loading the form…'));
      connectBox = mine;
      api('/models').then(({ allowLocal }) => {
        mine.replaceChildren(connectForm({ allowLocal, prefix: 'guide-m' }, connected).form);
        if (log.lastChild?.contains(mine)) log.lastChild.scrollIntoView({ block: 'start' });
      }).catch(err => mine.replaceChildren(alertBox('critical', null, err.message)));
    }
    log.lastChild.querySelector('.guide-bubble').after(connectBox);
  }
  async function connected(saved) {
    if (saved.warning) toast(saved.warning, 'error');
    connectBox?.remove();
    connectBox = null;
    loadMeta().catch(() => {});
    loadModels().catch(() => {});
    while (sending) await new Promise(r => setTimeout(r, 300));
    await send(saved.label, saved.id); // goes on with the test that was waiting
  }
  function welcome() {
    log.replaceChildren(h('div.guide-msg',
      h('div.guide-bubble', richText('Hello! I am the AI guide. Ask me anything about BreakTheMachine, or tell me which test to run. I always ask for your approval before a test starts.\n\nYou can write in English, Hindi or Hinglish.')),
      h('div.guide-options', EXAMPLES.map(o => h('button.chip-btn', { type: 'button', onclick: () => send(o) }, o)))));
  }

  // ---------- sending ----------
  async function send(text, targetId) {
    const message = text.trim();
    if (!message || sending) return;
    sending = true;
    sendBtn.disabled = true;
    add({ role: 'user', text: message });
    const mine = log.lastChild;
    const wait = h('div.guide-msg', h('div.guide-bubble.row', h('span.spinner'), h('span.muted', 'Thinking…')));
    const slow = setTimeout(() => { wait.querySelector('.muted').textContent = 'Still working. Free AI plans allow few requests a minute, so this can take a while…'; }, 12_000);
    log.append(wait);
    toEnd();
    try {
      const { message: answer } = await api('/guide/messages', { method: 'POST', body: { text: message, ...(model.value ? { modelId: model.value } : {}), ...(targetId ? { targetId } : {}) } });
      wait.remove();
      add(answer);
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
    const saved = sessionStorage.getItem(MODEL_KEY);
    model.replaceChildren(...(d.models.length ? d.models.map(m => h('option', { value: m.id }, `${m.label}${m.mine ? ' · yours' : ''}`)) : [h('option', { value: '' }, 'Without AI')]));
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
  const panel = h('aside.guide-panel', { 'aria-label': 'AI guide', hidden: true },
    h('div.guide-head', icon('sparkle'), h('b', 'AI guide'), h('div.spacer'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Open the guide on its own page', title: 'Full page', onclick: () => go('/guide') }, icon('arrow')),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close the guide', title: 'Close', onclick: () => { close(); button.focus(); } }, icon('x'))),
    slot);
  const button = h('button.guide-launch', { type: 'button', 'aria-expanded': 'false', onclick: open }, icon('sparkle'), 'Ask the guide');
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
