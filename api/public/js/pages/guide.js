import { t } from '../i18n.js';
import { h } from '../dom.js';
import { guideChat } from '../guide.js';

export async function guidePage({ el }) {
  const chat = guideChat();
  el.append(
    h('div.page-head', h('div', h('h1', t('AI guide')),
      h('p.sub', t('Ask what anything here means, which test fits your AI, or how to read a result. Tell it to run a test, and it starts after you approve. In English, Hindi or Hinglish.')))),
    h('div.card.guide-page', chat.el));
  await chat.load();
}
