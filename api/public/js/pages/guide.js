import { t } from '../i18n.js';
import { h } from '../dom.js';
import { guideChat } from '../guide.js';

export async function guidePage({ el }) {
  const chat = guideChat();
  el.append(
    h('div.page-head', h('div', h('h1', t('AI guide')),
      h('p.sub', t('Not sure what something means, or which test to run? Just ask. You can also tell it to run a test, and it will check with you first. English, Hindi or Hinglish, all fine.')))),
    h('div.card.guide-page', chat.el));
  await chat.load();
}
