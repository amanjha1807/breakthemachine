import { toRoman } from './roman.js';

// Turns speech into text with the speech recognition of the browser. It needs no
// key and no AI request. The page has to be on https or localhost.
const Recognition = () => window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const canListen = () => Boolean(Recognition());

const PAUSE = 2500; // silence that ends the message
const NOTHING = 9000; // silence at the start

// Hinglish is spoken Hindi, written in Roman letters.
const SPOKEN = { en: 'en-IN', hi: 'hi-IN', hinglish: 'hi-IN' };

// onText(text) gets everything said so far. onEnd(problem) comes once: null, or
// 'blocked', 'nothing', 'offline', 'nomic', 'failed'. Returns { stop, cancel };
// after cancel() neither is called again.
export function listen({ lang, onText, onEnd }) {
  const rec = new (Recognition())();
  let timer;
  let heard = false;
  let problem = null;
  let over = false;
  rec.lang = SPOKEN[lang] ?? SPOKEN.en;
  rec.interimResults = true;
  // Chrome on Android repeats words in this mode, so there one pause ends it.
  rec.continuous = !/Android/i.test(navigator.userAgent);
  const wait = ms => { clearTimeout(timer); timer = setTimeout(() => rec.stop(), ms); };
  const end = why => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    onEnd(why);
  };
  rec.onresult = e => {
    if (over) return;
    const text = [...e.results].map(r => r[0].transcript.trim()).filter(Boolean).join(' ');
    if (!text) return;
    heard = true;
    wait(PAUSE);
    onText(lang === 'hinglish' ? toRoman(text) : text);
  };
  rec.onerror = e => {
    problem = { 'not-allowed': 'blocked', 'service-not-allowed': 'blocked', 'no-speech': 'nothing', network: 'offline', 'audio-capture': 'nomic', aborted: 'nothing' }[e.error] ?? 'failed';
  };
  rec.onend = () => end(heard ? null : problem ?? 'nothing');
  // The clock starts when the microphone is on, not while the browser asks for permission.
  rec.onstart = () => { if (!over) wait(NOTHING); };
  try {
    rec.start();
  } catch {
    queueMicrotask(() => end('failed'));
  }
  return {
    stop: () => rec.stop(),
    cancel: () => { over = true; clearTimeout(timer); rec.abort(); },
  };
}
