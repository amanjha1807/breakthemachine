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
  { id: 'ollama', name: 'Ollama', note: t('On your computer'), url: 'http://localhost:11434/v1', local: true },
  { id: 'lmstudio', name: 'LM Studio', note: t('On your computer'), url: 'http://localhost:1234/v1', local: true },
  { id: 'other', name: t('Another service'), note: t('Your own address'), url: '', custom: true },
];
const TYPE_IT = '\u0000type';

// Used on the Connect your LLM page and in the guide's chat. `prefix` keeps the ids
// apart when both are on the screen.
export function connectForm({ allowLocal, prefix = 'm' }, onSaved) {
  const providers = PROVIDERS.filter(p => allowLocal || !p.local);
  let provider = providers[0];

  const cards = providers.map(p => h('button.provider', { type: 'button', dataset: { id: p.id }, onclick: () => pick(p) }, h('b', p.name), h('span.tiny.muted', p.note || '\u00a0')));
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
  function pick(p) {
    provider = p;
    for (const c of cards) c.setAttribute('aria-pressed', String(c.dataset.id === p.id));
    url.value = p.url;
    urlField.hidden = !p.custom && !p.local;
    key.value = '';
    typed.value = '';
    keyField.hidden = Boolean(p.local);
    keyHint.replaceChildren(p.keys
      ? h('span', t('Create one at '), h('a', { href: p.keys, target: '_blank', rel: 'noopener noreferrer' }, new URL(p.keys).hostname), t(', then paste it here.'))
      : t('Leave this empty if the service doesn\'t need a key.'));
    msg.replaceChildren();
    clearModels();
    if (p.local) modelHint.textContent = t`Start ${p.name} first, then show the list.`;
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
        modelHint.textContent = provider.local ? t`${provider.name} is running but has no models yet. Download one there first.` : t('We couldn\'t find any chat models there. Type the exact name.');
        return;
      }
      select.replaceChildren(h('option', { value: '' }, t`Choose one of ${models.length} models`), ...models.map(m => h('option', { value: m }, m)), h('option', { value: TYPE_IT }, t('Type the name myself…')));
      select.value = '';
      select.hidden = false;
      typed.hidden = true;
      modelHint.textContent = t('Which model do you want to test?');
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

  const form = h('form.card', { novalidate: true },
    h('div.card-head', h('h2', t('New connection')), h('span.sub', t('Three steps. No files to edit.'))),
    h('div.card-body.stack', { style: { gap: '20px' } },
      h('section', h('h3', t('1. Where does your model run?')), h('div.providers.mt-s', { role: 'group', 'aria-label': t('Provider') }, cards)),
      h('section.stack', h('h3', t('2. Add your key')), urlField, keyField),
      h('section', h('h3', t('3. Choose the model')),
        h('div.grid.g2.mt-s',
          h('div.field', h('b', t('Model')), modelHint, select, typed, h('div.mt-s', load)),
          h('label.field', { for: `${prefix}-label` }, t('Display name (optional)'), h('span.hint', t('This is the name you\'ll see in your results.')), label))),
      msg,
      h('div', h('div.row', submit, h('span.small.muted', t('We\'ll send one short question to make sure it works.'))),
        h('p.small.muted.mt-s', t('Your key is encrypted and never shown again. Tests run on your own account with the provider, so its limits and prices apply. The Safety and Prompt injection tests send risky questions on purpose, so make sure your provider allows that.')))));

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
  pick(provider);
  return { form, reset: () => { pick(providers[0]); form.scrollIntoView({ block: 'start' }); } };
}
