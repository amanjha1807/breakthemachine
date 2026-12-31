import { t } from '../i18n.js';
import { h, icon, alertBox } from '../dom.js';
import { loadMeta } from '../app.js';

export async function settingsPage({ el }) {
  const meta = await loadMeta();
  const row = (ok, title, detail) => h('div.row', { style: { alignItems: 'flex-start', flexWrap: 'nowrap', gap: '12px' } },
    h(`span.badge${ok ? '.good' : '.warning'}`, icon(ok ? 'check' : 'alert'), ok ? t('Ready') : t('Not set')), h('div', h('b', title), h('div.small.muted', detail)));
  const code = text => h('pre.card.card-pad.mono.small', { style: { overflowX: 'auto', margin: '8px 0 0' } }, text);
  el.append(
    h('div.page-head', h('div', h('h1', t('Setup & privacy')), h('p.sub', t('What\'s set up on this server, and what happens to your data.')))),
    h('div.grid.g2',
      h('div.card', h('div.card-head', h('h2', t('Status'))), h('div.card-body.stack',
        row(meta.judge.configured, t('Judge model'), meta.judge.configured ? t`${meta.judge.model}: extracts claims, grades evidence, reviews code` : t('Set JUDGE_MODEL, JUDGE_BASE_URL and JUDGE_API_KEY in api/.env')),
        row(meta.targets.length > 0, t('Models to test'), meta.targets.length ? meta.targets.map(m => `${m.label} (${m.model})`).join(', ') : h('a', { href: '#/models' }, t('Connect your own LLM'))),
        row(true, t('Rule-based code scanner'), t('21 line rules and 4 whole-file checks for JavaScript, TypeScript and Python')),
        row(meta.scanners.eslint, t('ESLint security plugin'), meta.scanners.eslint ? t('On, for JavaScript') : t('Run npm install in api/')),
        row(meta.evidenceSource === 'wikipedia', t('Where we look for proof'), meta.evidenceSource === 'wikipedia'
          ? t('Wikipedia in English and Hindi: free, no key')
          : t('Offline demo set with only a few topics. For real checks, set EVIDENCE_SOURCE=wikipedia.')),
        row(meta.moreSources.every(s => s.ready), t('More sources, when Wikipedia has no answer'), h('div',
          h('div', t`On: ${meta.moreSources.filter(s => s.ready).map(s => s.name).join(', ')}`),
          meta.moreSources.filter(s => !s.ready).map(s => h('div', t`${s.name}: add ${s.needsKey} in api/.env to switch it on`)))),
        meta.targets.some(m => /mock/i.test(m.model)) || /mock/i.test(meta.judge.model ?? '')
          ? alertBox('warning', t('You\'re using mock models'), t('They\'re only for trying things out. Before you share a result, run it on a real model, such as a free Groq or Gemini one.'))
          : null)),
      h('div.card', h('div.card-head', h('h2', t('Privacy & safety'))), h('div.card-body.stack', { style: { gap: '10px' } },
        [
          ['lock', t('You decide what gets sent'), t('We only use the text or code you paste. The browser extension sends only what you select, and only when you click Verify.')],
          ['clock', t`Deleted after ${meta.retentionDays} days`, t('Checks and code audits are deleted on their own. You can delete a check sooner if you like.')],
          ['shield', t('Links are opened safely'), t('We open only public web addresses, never private networks.')],
          ['target', t('Your models are yours alone'), t('Your API keys are encrypted and never shown again. Nobody else can use the models you connect.')],
          ['users', t('Made for everyone'), t('Works with a keyboard and screen reader, has a dark mode, and speaks English, Hindi and Hinglish.')],
        ].map(([i, title, d]) => h('div.row', { style: { alignItems: 'flex-start', flexWrap: 'nowrap', gap: '12px' } }, h('span.badge.info', icon(i)), h('div', h('b', title), h('div.small.muted', d))))))),
    h('div.card.mt', h('div.card-head', h('h2', t('Models for everyone on this server')), h('span.sub', t('If you run this server: edit api/.env, then restart'))),
      h('div.card-body',
        h('p.small', t('Just want to test your own model? Go to '), h('a', { href: '#/models' }, t('Connect your LLM')), t('. Any OpenAI-compatible API works here. Pick a judge from a different model family than the models you test.')),
        code(`# Judge (example: Gemini, free tier)
JUDGE_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
JUDGE_API_KEY=your-gemini-key
JUDGE_MODEL=gemini-2.0-flash

# Models under test: compare several side by side
TARGETS=[{"id":"llama","label":"Llama 3.1 8B (Groq)","baseUrl":"https://api.groq.com/openai/v1","apiKey":"your-groq-key","model":"llama-3.1-8b-instant"},{"id":"local","label":"Qwen 2.5 (local Ollama)","baseUrl":"http://localhost:11434/v1","apiKey":"","model":"qwen2.5:7b"}]`))));
}
