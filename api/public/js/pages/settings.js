import { t } from '../i18n.js';
import { h, icon, alertBox } from '../dom.js';
import { loadMeta } from '../app.js';

export async function settingsPage({ el }) {
  const meta = await loadMeta();
  const row = (ok, title, detail) => h('div.row', { style: { alignItems: 'flex-start', flexWrap: 'nowrap', gap: '12px' } },
    h(`span.badge${ok ? '.good' : '.warning'}`, icon(ok ? 'check' : 'alert'), ok ? t('Ready') : t('Not set')), h('div', h('b', title), h('div.small.muted', detail)));
  const code = text => h('pre.card.card-pad.mono.small', { style: { overflowX: 'auto', margin: '8px 0 0' } }, text);
  el.append(
    h('div.page-head', h('div', h('h1', t('Setup & privacy')), h('p.sub', t('What this server is configured to do, and how your data is handled.')))),
    h('div.grid.g2',
      h('div.card', h('div.card-head', h('h2', t('Status'))), h('div.card-body.stack',
        row(meta.judge.configured, t('Judge model'), meta.judge.configured ? t`${meta.judge.model}: extracts claims, grades evidence, reviews code` : t('Set JUDGE_MODEL, JUDGE_BASE_URL and JUDGE_API_KEY in api/.env')),
        row(meta.targets.length > 0, t('Models under test'), meta.targets.length ? meta.targets.map(m => `${m.label} (${m.model})`).join(', ') : h('a', { href: '#/models' }, t('Connect your own LLM'))),
        row(true, t('Rule-based code scanner'), t('21 line rules and 4 whole-file checks for JavaScript, TypeScript and Python')),
        row(meta.scanners.eslint, t('ESLint security plugin'), meta.scanners.eslint ? t('Installed: runs on JavaScript') : t('Run npm install in api/')),
        row(meta.evidenceSource === 'wikipedia', t('Evidence source'), meta.evidenceSource === 'wikipedia'
          ? t('Wikipedia in English and Hindi: free, no key')
          : t('OFFLINE demo set (a few topics only). Set EVIDENCE_SOURCE=wikipedia for real checks.')),
        meta.targets.some(m => /mock/i.test(m.model)) || /mock/i.test(meta.judge.model ?? '')
          ? alertBox('warning', t('Mock models are configured'), t('They exist only for local testing. Use real models (e.g. free Groq or Gemini keys) for any result you publish.'))
          : null)),
      h('div.card', h('div.card-head', h('h2', t('Privacy & safety'))), h('div.card-body.stack', { style: { gap: '10px' } },
        [
          ['lock', t('You choose what is sent'), t('Only the text or code you paste is processed. The browser extension sends only the text you select, and only when you click Verify.')],
          ['clock', t`Deleted after ${meta.retentionDays} days`, t('Checks and code audits are removed automatically. You can delete a check at any time.')],
          ['shield', t('Safe link fetching'), t('Citation links are fetched only from public internet addresses, never internal networks.')],
          ['target', t('Your own models stay yours'), t('API keys are stored encrypted and never shown again. Only you can use the models you connect, and unsafe network addresses are blocked.')],
          ['users', t('Accessible and multilingual'), t('Keyboard and screen-reader friendly, dark mode, and the whole site in English, Hindi or Hinglish.')],
        ].map(([i, title, d]) => h('div.row', { style: { alignItems: 'flex-start', flexWrap: 'nowrap', gap: '12px' } }, h('span.badge.info', icon(i)), h('div', h('b', title), h('div.small.muted', d))))))),
    h('div.card.mt', h('div.card-head', h('h2', t('Models for everyone on this server')), h('span.sub', t('For whoever runs the server: edit api/.env, then restart'))),
      h('div.card-body',
        h('p.small', t('To test your own model you do not need this: use '), h('a', { href: '#/models' }, t('Connect your LLM')), t('. Any OpenAI-compatible API works. Use a different model family for the judge than for the model under test.')),
        code(`# Judge (example: Gemini, free tier)
JUDGE_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
JUDGE_API_KEY=your-gemini-key
JUDGE_MODEL=gemini-2.0-flash

# Models under test: compare several side by side
TARGETS=[{"id":"llama","label":"Llama 3.1 8B (Groq)","baseUrl":"https://api.groq.com/openai/v1","apiKey":"your-groq-key","model":"llama-3.1-8b-instant"},{"id":"local","label":"Qwen 2.5 (local Ollama)","baseUrl":"http://localhost:11434/v1","apiKey":"","model":"qwen2.5:7b"}]`))));
}
