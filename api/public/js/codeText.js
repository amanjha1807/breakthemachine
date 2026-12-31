// Fixed explanations of the code auditor, such as why a finding matters. On the Hindi
// site they are in Hinglish, like the explanations that the AI writes about code.
import { lang, makeServerText, ts } from './i18n.js';

let translate = ts;
if (lang === 'hi') {
  try {
    const { texts, server } = await import('./lang/hinglish.js');
    translate = makeServerText(server, texts);
  } catch (err) {
    console.error('The Hinglish texts could not be loaded, so findings are in Hindi.', err);
  }
}
export const tsCode = translate;
// The language that explanations of code are written in now.
export const codeLang = lang === 'hi' ? 'hinglish' : lang;
