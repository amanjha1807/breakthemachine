import { afterEach, describe, expect, it, vi } from 'vitest';
import { toRoman } from '../public/js/roman.js';
import { canListen, listen } from '../public/js/speech.js';
import { languageOf } from '../src/guide/language.js';

describe('spoken Hindi in Roman letters', () => {
  it('reads like typed Hinglish', () => {
    for (const [hindi, roman] of [
      ['मेरा लास्ट टेस्ट कैसा था', 'mera last test kaisa tha'],
      ['मैथ्स टेस्ट चलाओ', 'maths test chalao'],
      ['मेरा कोड चेक करो', 'mera code check karo'],
      ['हैलुसिनेशन क्या होता है', 'hallucination kya hota hai'],
      ['मुझे कौन सा टेस्ट चुनना चाहिए', 'mujhe kaun sa test chunna chahiye'],
      ['इसका मतलब समझाओ', 'iska matlab samjhao'],
      ['१० सवाल। नाम बदलना गलत है', '10 sawaal. naam badalna galat hai'],
      ['मेरे Llama मॉडल का स्कोर', 'mere Llama model ka score'],
      ['ज़रूर, लड़का और फ़र्क', 'zarur, larka aur fark'],
    ]) expect(toRoman(hindi)).toBe(roman);
  });
  it('is seen as Hinglish, so the reply is Hinglish too', () => {
    for (const q of ['मेरा लास्ट टेस्ट कैसा था', 'मैथ्स टेस्ट चलाओ', 'मेरा कोड चेक करो', 'साइटेशन चेक क्या है']) expect(languageOf(toRoman(q)), q).toBe('hinglish');
  });
  it('leaves no Hindi letter', () => {
    expect(toRoman('क्ष ज्ञ श्री ऋण अंग्रेज़ी ॐ दुःख पाँच ऑफ़िस')).not.toMatch(/[\u0900-\u097f]/);
  });
});

describe('the microphone', () => {
  let rec;
  const setup = () => {
    vi.useFakeTimers();
    class Fake { constructor() { rec = this; } start() { this.onstart(); } stop() { this.onend(); } abort() { this.onerror({ error: 'aborted' }); this.onend(); } }
    vi.stubGlobal('window', { webkitSpeechRecognition: Fake });
    vi.stubGlobal('navigator', { userAgent: 'x' });
  };
  const say = (...parts) => rec.onresult({ results: parts.map(transcript => [{ transcript }]) });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('writes what it hears, and ends after a pause', () => {
    setup();
    expect(canListen()).toBe(true);
    const texts = [];
    const onEnd = vi.fn();
    listen({ lang: 'hinglish', onText: t => texts.push(t), onEnd });
    expect(rec.lang).toBe('hi-IN');
    say('मेरा');
    vi.advanceTimersByTime(2000);
    say('मेरा टेस्ट ', ' चलाओ');
    vi.advanceTimersByTime(2000);
    expect(onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(texts).toEqual(['mera', 'mera test chalao']);
    expect(onEnd.mock.calls).toEqual([[null]]);
  });
  it('says what went wrong', () => {
    for (const [error, problem] of [['not-allowed', 'blocked'], ['network', 'offline'], ['audio-capture', 'nomic'], ['language-not-supported', 'failed'], ['no-speech', 'nothing']]) {
      setup();
      const onEnd = vi.fn();
      listen({ lang: 'en', onText() {}, onEnd });
      rec.onerror({ error });
      rec.onend();
      expect(onEnd.mock.calls).toEqual([[problem]]);
    }
  });
  it('is quiet after cancel', () => {
    setup();
    const onText = vi.fn();
    const onEnd = vi.fn();
    listen({ lang: 'en', onText, onEnd }).cancel();
    say('late');
    expect(onText).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });
});
