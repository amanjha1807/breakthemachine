import { api } from './api.js';
import { h, icon, busy, alertBox } from './dom.js';

// Any service with an OpenAI-compatible API works. These fill in the address.
const PROVIDERS = [
  { id: 'groq', name: 'Groq', note: 'Free plan', url: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys' },
  { id: 'gemini', name: 'Google Gemini', note: 'Free plan', url: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', name: 'OpenRouter', note: 'Many models, some free', url: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys' },
  { id: 'openai', name: 'OpenAI', note: 'Paid', url: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  { id: 'claude', name: 'Anthropic Claude', note: 'Paid', url: 'https://api.anthropic.com/v1', keys: 'https://platform.claude.com/settings/keys' },
  { id: 'mistral', name: 'Mistral', note: '', url: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys' },
  { id: 'deepseek', name: 'DeepSeek', note: 'Paid', url: 'https://api.deepseek.com', keys: 'https://platform.deepseek.com/api_keys' },
  { id: 'ollama', name: 'Ollama', note: 'On your computer', url: 'http://localhost:11434/v1', local: true },
  { id: 'lmstudio', name: 'LM Studio', note: 'On your computer', url: 'http://localhost:1234/v1', local: true },
  { id: 'other', name: 'Another service', note: 'Your own address', url: '', custom: true },
];
const TYPE_IT = '\u0000type';

// Used on the Connect your LLM page and in the guide's chat. `prefix` keeps the ids
// apart when both are on the screen.
export function connectForm({ allowLocal, prefix = 'm' }, onSaved) {
  const providers = PROVIDERS.filter(p => allowLocal || !p.local);
  let provider = providers[0];

  const cards = providers.map(p => h('button.provider', { type: 'button', dataset: { id: p.id }, onclick: () => pick(p) }, h('b', p.name), h('span.tiny.muted', p.note || '\u00a0')));
  const url = h('input', { type: 'url', id: `${prefix}-url`, maxlength: 500, placeholder: 'https://api.example.com/v1', autocomplete: 'off', spellcheck: 'false' });
  const urlField = h('label.field', { for: `${prefix}-url` }, 'API address', h('span.hint', 'From the service’s documentation. It must be “OpenAI-compatible” and usually ends in /v1.'), url);
  const key = h('input', { type: 'password', id: `${prefix}-key`, maxlength: 500, autocomplete: 'off', spellcheck: 'false' });
  const keyHint = h('span.hint');
  const keyField = h('div.field', h('label.field', { for: `${prefix}-key` }, 'API key'), keyHint, key);
  const select = h('select', { id: `${prefix}-select`, 'aria-label': 'Choose a model' });
  const typed = h('input', { type: 'text', id: `${prefix}-model`, maxlength: 200, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Model name' });
  const modelHint = h('span.hint');
  const load = h('button.btn.secondary.sm', { type: 'button', onclick: () => loadModels() }, icon('refresh'), h('span', 'Show available models'));
  const label = h('input', { type: 'text', id: `${prefix}-label`, maxlength: 60, autocomplete: 'off', placeholder: 'Same as the model name' });
  const msg = h('div', { role: 'alert' });
  const submit = h('button.btn', { type: 'submit' }, icon('link'), 'Test and connect');

  // Each lookup has a number, so a slow answer for an earlier key is ignored.
  let lookup = 0;
  function clearModels() {
    lookup++;
    busy(load, false);
    select.hidden = true;
    select.replaceChildren();
    typed.hidden = false;
    modelHint.textContent = 'Show the list and choose one, or type the exact name.';
  }
  function pick(p) {
    provider = p;
    for (const c of cards) c.setAttribute('aria-pressed', String(c.dataset.id === p.id));
    url.value = p.url;
    urlField.hidden = !p.custom && !p.local;
    key.value = '';
    typed.value = '';
    keyField.hidden = Boolean(p.local);
    keyHint.replaceChildren(p.keys
      ? h('span', 'Create one at ', h('a', { href: p.keys, target: '_blank', rel: 'noopener noreferrer' }, new URL(p.keys).hostname), ', then paste it here.')
      : 'Leave this empty if the service does not need one.');
    msg.replaceChildren();
    clearModels();
    if (p.local) modelHint.textContent = `Start ${p.name} first, then show the list.`;
  }

  async function loadModels() {
    if (!url.value.trim()) return url.focus();
    clearModels();
    const mine = lookup;
    busy(load, true, 'Loading…');
    try {
      const { models } = await api('/models/available', { method: 'POST', body: { baseUrl: url.value, apiKey: key.value } });
      if (mine !== lookup) return;
      if (!models.length) {
        modelHint.textContent = provider.local ? `${provider.name} is running but has no models yet. Download one there first.` : 'The service listed no chat models. Type the exact name.';
        return;
      }
      select.replaceChildren(h('option', { value: '' }, `Choose one of ${models.length} models`), ...models.map(m => h('option', { value: m }, m)), h('option', { value: TYPE_IT }, 'Type the name myself…'));
      select.value = '';
      select.hidden = false;
      typed.hidden = true;
      modelHint.textContent = 'Choose the model you want to test.';
    } catch (err) {
      if (mine === lookup) modelHint.textContent = `The list could not be loaded. ${err.message}`;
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

  const form = h('form.card', { novalidate: true },
    h('div.card-head', h('h2', 'New connection'), h('span.sub', 'Three steps, no files to edit')),
    h('div.card-body.stack', { style: { gap: '20px' } },
      h('section', h('h3', '1. Where does your model run?'), h('div.providers.mt-s', { role: 'group', 'aria-label': 'Provider' }, cards)),
      h('section.stack', h('h3', '2. Give access'), urlField, keyField),
      h('section', h('h3', '3. Choose the model'),
        h('div.grid.g2.mt-s',
          h('div.field', h('b', 'Model'), modelHint, select, typed, h('div.mt-s', load)),
          h('label.field', { for: `${prefix}-label` }, 'Display name (optional)', h('span.hint', 'How it appears in your results.'), label))),
      msg,
      h('div', h('div.row', submit, h('span.small.muted', 'Sends one short question to check that it works.')),
        h('p.small.muted.mt-s', 'Your key is stored encrypted and never shown again. Tests use your own account with the provider, so its limits and prices apply. The Safety and Prompt injection tests send risky questions on purpose, so check that your provider allows this.'))));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const model = (select.hidden || select.value === TYPE_IT ? typed.value : select.value).trim();
    const missing = !url.value.trim() ? 'Enter the API address.' : provider.keys && !key.value.trim() ? 'Paste your API key.' : !model ? 'Choose or type a model.' : null;
    if (missing) return msg.replaceChildren(alertBox('critical', null, missing));
    msg.replaceChildren();
    busy(submit, true, 'Asking it a question…');
    try {
      const saved = await api('/models', { method: 'POST', body: { baseUrl: url.value, apiKey: key.value, model, label: label.value } });
      label.value = '';
      pick(provider); // also clears the key from the page
      await onSaved(saved);
    } catch (err) {
      msg.replaceChildren(alertBox('critical', 'Not connected', err.message));
    } finally {
      busy(submit, false);
    }
  });
  pick(provider);
  return { form, reset: () => { pick(providers[0]); form.scrollIntoView({ block: 'start' }); } };
}
