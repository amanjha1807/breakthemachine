import { h } from './dom.js';
import { lang, LANGUAGES, setLanguage, t } from './i18n.js';

// English, Hindi and Hinglish side by side, so one click changes the whole site.
export const languageSwitch = () => h('div.seg.lang-switch', { role: 'group', 'aria-label': t('Language') },
  LANGUAGES.map(l => h('button', { type: 'button', lang: l.html, title: l.name, 'aria-label': l.name, 'aria-pressed': String(l.id === lang), onclick: () => setLanguage(l.id) },
    h('span.full', l.name), h('span.short', l.short))));
