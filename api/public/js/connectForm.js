import { t } from './i18n.js';
import { api } from './api.js';
import { h, icon, busy, alertBox } from './dom.js';

// Any service with an OpenAI-compatible API works. These fill in the address.
const PROVIDERS = [
  { id: 'groq', name: 'Groq', note: t('Free plan'), url: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys' },
  { id: 'gemini', name: 'Google Gemini', note: t('Free plan'), url: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', name: 'OpenRouter', note: t('Many models, some free'), url: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys' },
  { id: 'openai', name: 'OpenAI', note: t('Paid'), url: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  { id: 'claude', name: 'Anthropic Claude', note: t('Paid'), url: 'https://api.anthropic.com/v1', keys: 'https://platform.claude.com/settings/keys' },
  { id: 'mistral', name: 'Mistral', note: '', url: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys' },
  { id: 'deepseek', name: 'DeepSeek', note: t('Paid'), url: 'https://api.deepseek.com', keys: 'https://platform.deepseek.com/api_keys' },
  { id: 'other', name: t('Another service'), note: t('Your own address'), url: '', custom: true },
];
// Programs that run a model on the person's own computer. The server looks which of
// them are running (GET /models/local). onlyIfFound: shown only when it is.
const LOCAL = [
  { id: 'ollama', name: 'Ollama', url: 'http://localhost:11434/v1', local: true, setup: 'ollama' },
  { id: 'lmstudio', name: 'LM Studio', url: 'http://localhost:1234/v1', local: true, setup: 'lmstudio' },
  { id: 'jan', name: 'Jan', url: 'http://localhost:1337/v1', local: true, onlyIfFound: true },
  { id: 'llamacpp', name: 'llama.cpp', url: 'http://localhost:8080/v1', local: true, onlyIfFound: true },
  { id: 'otherlocal', name: t('Another program'), note: t('Your own address'), url: '', local: true, custom: true },
];
const TYPE_IT = '\u0000type';

// Used on the Connect your LLM page and in the guide's chat. `prefix` keeps the ids
// apart when both are on the screen.
export function connectForm({ allowLocal, prefix = 'm' }, onSaved) {
  let place = 'online';
  let provider = PROVIDERS[0];
  let found = null; // what is running on this computer: null until we have looked

  const places = [
    ['online', 'globe', t('Online service'), t('Groq, Gemini, OpenAI and others, with an API key')],
    ['local', 'laptop', t('On my computer'), t('Ollama, LM Studio and others. Free, no API key')],
  ].map(([id, ico, name, note]) => h('button.mode-card', { type: 'button', dataset: { place: id }, onclick: () => setPlace(id) },
    h('div.mode-ico', icon(ico)), h('div', h('b', name), h('div.small.muted', note))));
  const cards = h('div.providers.mt-s', { role: 'group', 'aria-label': t('Provider') });
  const stepTwo = h('h3');
  const look = h('button.btn.secondary.sm', { type: 'button', onclick: () => findLocal() }, icon('refresh'), h('span', t('Look again')));
  const lookText = h('span.small.muted', { role: 'status' });
  const lookRow = h('div.row', look, lookText);
  const setup = h('div.local-setup');
  const url = h('input', { type: 'url', id: `${prefix}-url`, maxlength: 500, placeholder: 'https://api.example.com/v1', autocomplete: 'off', spellcheck: 'false' });
  const urlField = h('label.field', { for: `${prefix}-url` }, t('API address'), h('span.hint', t('Copy it from the service’s docs. It must be “OpenAI-compatible” and usually ends in /v1.')), url);
  const key = h('input', { type: 'password', id: `${prefix}-key`, maxlength: 500, autocomplete: 'off', spellcheck: 'false' });
  const keyHint = h('span.hint');
  const keyField = h('div.field', h('label.field', { for: `${prefix}-key` }, t('API key')), keyHint, key);
  const select = h('select', { id: `${prefix}-select`, 'aria-label': t('Choose a model') });
  const typed = h('input', { type: 'text', id: `${prefix}-model`, maxlength: 200, autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Model name') });
  const modelHint = h('span.hint');
  const load = h('button.btn.secondary.sm', { type: 'button', onclick: () => loadModels() }, icon('refresh'), h('span', t('See available models')));
  const label = h('input', { type: 'text', id: `${prefix}-label`, maxlength: 60, autocomplete: 'off', placeholder: t('Same as the model name') });
  const msg = h('div', { role: 'alert' });
  const submit = h('button.btn', { type: 'submit' }, icon('link'), t('Test and connect'));

  // Each lookup has a number, so a slow answer for an earlier key is ignored.
  let lookup = 0;
  function clearModels() {
    lookup++;
    busy(load, false);
    select.hidden = true;
    select.replaceChildren();
    typed.hidden = false;
    modelHint.textContent = t('Pick one from the list, or type the exact name.');
  }
  function showModels(models) {
    select.replaceChildren(h('option', { value: '' }, t`Choose one of ${models.length} models`), ...models.map(m => h('option', { value: m }, m)), h('option', { value: TYPE_IT }, t('Type the name myself…')));
    select.value = models.length === 1 ? models[0] : '';
    select.hidden = false;
    typed.hidden = true;
    modelHint.textContent = t('Which model do you want to test?');
  }

  const running = p => found?.find(x => x.id === p.id);
  function noteOf(p) {
    if (!p.local || p.custom) return p.note || '\u00a0';
    const r = running(p);
    if (!r) return found ? t('Not running') : '\u00a0';
    return r.needsKey ? t('Running, needs a key') : t`Running, models: ${r.models.length}`;
  }
  function drawCards() {
    const list = place === 'local' ? LOCAL.filter(p => !p.onlyIfFound || running(p)) : PROVIDERS;
    cards.replaceChildren(...list.map(p => h('button.provider', { type: 'button', dataset: { id: p.id }, 'aria-pressed': String(p === provider), onclick: () => pick(p) },
      h('b', p.name), h(`span.tiny${running(p) ? '.is-running' : '.muted'}`, noteOf(p)))));
  }

  function setPlace(id) {
    place = id;
    const local = id === 'local';
    for (const b of places) b.setAttribute('aria-pressed', String(b.dataset.place === id));
    const offline = local && !allowLocal;
    notHere.hidden = !offline;
    rest.hidden = offline;
    if (offline) return;
    stepTwo.textContent = local ? t('2. Choose the program that runs it') : t('2. Choose the service and add your key');
    lookRow.hidden = !local;
    onlineNote.hidden = local;
    localNote.hidden = !local;
    pick(local ? LOCAL[0] : PROVIDERS[0]);
    if (local) findLocal();
  }

  function pick(p) {
    provider = p;
    const r = running(p);
    drawCards();
    url.value = p.url;
    url.placeholder = p.local ? 'http://localhost:5000/v1' : 'https://api.example.com/v1';
    urlField.hidden = !p.custom;
    key.value = '';
    typed.value = '';
    keyField.hidden = Boolean(p.local && !p.custom && !r?.needsKey);
    keyHint.replaceChildren(p.keys
      ? h('span', t('Create one at '), h('a', { href: p.keys, target: '_blank', rel: 'noopener noreferrer' }, new URL(p.keys).hostname), t(', then paste it here.'))
      : r?.needsKey ? t`${p.name} asks for a key. Copy it from its server settings.`
        : t('Leave this empty if the service doesn\'t need a key.'));
    msg.replaceChildren();
    clearModels();
    if (r?.models.length) showModels(r.models);
    drawSetup(p, r);
  }

  // What to do when the chosen program is not running, or has no model yet.
  function drawSetup(p, r) {
    setup.hidden = !p.setup || !found || Boolean(r?.models.length);
    if (setup.hidden) return;
    const site = (href, name) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, name);
    const again = h('li', t('Come back here and click “Look again”.'));
    const download = h('li', t('Open PowerShell (or Terminal) and download a model. This one is small, about 2 GB:'), h('code.local-cmd', 'ollama pull llama3.2'));
    const steps = p.setup === 'ollama'
      ? [r ? null : h('li', t('Install Ollama from '), site('https://ollama.com/download', 'ollama.com/download'), t(' and open it. If you already have it, just open it.')), download, again]
      : [r ? null : h('li', t('Install LM Studio from '), site('https://lmstudio.ai/download', 'lmstudio.ai/download'), t(' and open it. If you already have it, just open it.')),
        h('li', t('Download a model inside LM Studio. A small one suits most laptops.')),
        r ? null : h('li', t('Open its Developer tab and turn on “Start server”.')), again];
    setup.replaceChildren(h('b', r ? t`${p.name} is running but has no models yet` : t`${p.name} is not running on this computer`), h('ol', steps));
  }

  // Looks for running programs, and opens the first one that has a model.
  let looking = false;
  async function findLocal() {
    if (looking) return;
    looking = true;
    lookText.textContent = t('Looking for models on this computer…');
    busy(look, true, t('Looking…'));
    try {
      const { programs } = await api('/models/local');
      found = programs;
      lookText.textContent = programs.length ? '' : t('We found no running program. Follow the steps below, or choose “Another program”.');
    } catch (err) {
      lookText.textContent = err.message;
    } finally {
      looking = false;
      busy(look, false);
    }
    // Not while the person is filling in something else.
    if (place !== 'local') return;
    if (provider.custom) return drawCards();
    const ready = LOCAL.find(p => running(p)?.models.length);
    pick(running(provider)?.models.length ? provider : ready ?? provider);
  }

  async function loadModels() {
    if (!url.value.trim()) return url.focus();
    clearModels();
    const mine = lookup;
    busy(load, true, t('Loading…'));
    try {
      const { models } = await api('/models/available', { method: 'POST', body: { baseUrl: url.value, apiKey: key.value } });
      if (mine !== lookup) return;
      if (!models.length) {
        modelHint.textContent = t('We couldn\'t find any chat models there. Type the exact name.');
        return;
      }
      showModels(models);
    } catch (err) {
      if (mine === lookup) modelHint.textContent = t`The list could not be loaded. ${err.message}`;
    } finally {
      if (mine === lookup) busy(load, false);
    }
  }
  select.addEventListener('change', () => {
    typed.hidden = select.value !== TYPE_IT;
    if (!typed.hidden) typed.focus();
  });
  key.addEventListener('change', () => { if (key.value.trim() && url.value.trim()) loadModels(); });
  url.addEventListener('change', clearModels);

  const onlineNote = h('p.small.muted.mt-s', t('Your key is encrypted and never shown again. Tests run on your own account with the provider, so its limits and prices apply. The Safety and Prompt injection tests send risky questions on purpose, so make sure your provider allows that.'));
  const localNote = h('p.small.muted.mt-s', t('The model runs on the computer where this app is running. Questions are sent one at a time, so a laptop can keep up. Start with Size 5, because each answer can take a while.'));
  const notHere = alertBox('info', t('This website cannot reach your computer'), t('It runs on a server on the internet. To test a model on your own computer, download BreakTheMachine, run it there, and open this page again.'));
  const rest = h('div.stack', { style: { gap: '20px' } },
    h('section.stack', h('div', stepTwo, cards), lookRow, setup, urlField, keyField),
    h('section', h('h3', t('3. Choose the model')),
      h('div.grid.g2.mt-s',
        h('div.field', h('b', t('Model')), modelHint, select, typed, h('div.mt-s', load)),
        h('label.field', { for: `${prefix}-label` }, t('Display name (optional)'), h('span.hint', t('This is the name you\'ll see in your results.')), label))),
    msg,
    h('div', h('div.row', submit, h('span.small.muted', t('We\'ll send one short question to make sure it works.'))), onlineNote, localNote));

  const form = h('form.card', { novalidate: true },
    h('div.card-head', h('h2', t('New connection')), h('span.sub', t('Three steps. No files to edit.'))),
    h('div.card-body.stack', { style: { gap: '20px' } },
      h('section', h('h3', t('1. Where does your model run?')), h('div.grid.g2.mt-s', { role: 'group', 'aria-label': t('1. Where does your model run?') }, places)),
      notHere, rest));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const model = (select.hidden || select.value === TYPE_IT ? typed.value : select.value).trim();
    const missing = !url.value.trim() ? t('Enter the API address.') : provider.keys && !key.value.trim() ? t('Paste your API key.') : !model ? t('Choose or type a model.') : null;
    if (missing) return msg.replaceChildren(alertBox('critical', null, missing));
    msg.replaceChildren();
    busy(submit, true, t('Asking it a question…'));
    try {
      const saved = await api('/models', { method: 'POST', body: { baseUrl: url.value, apiKey: key.value, model, label: label.value } });
      label.value = '';
      pick(provider); // also clears the key from the page
      await onSaved(saved);
    } catch (err) {
      msg.replaceChildren(alertBox('critical', t('Not connected'), err.message));
    } finally {
      busy(submit, false);
    }
  });
  setPlace('online');
  return { form, reset: () => { setPlace(place); form.scrollIntoView({ block: 'start' }); } };
}
