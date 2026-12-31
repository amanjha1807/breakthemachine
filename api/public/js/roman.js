// Writes Hindi letters in Roman letters, the way people type Hinglish: "मेरा लास्ट
// टेस्ट कैसा था" -> "mera last test kaisa tha". Browsers write spoken Hindi in Hindi
// letters only, so the microphone of the AI guide needs this for Hinglish.

// Words whose usual spelling does not follow from the letters.
const WORDS = new Map(`
में mein|मैं main|हैं hain|है hai|हूँ hoon|हूं hoon|हाँ haan|हां haan|नहीं nahi|यह yeh|ये ye|वह woh|वो woh|क्यों kyun|क्यूँ kyun|कौन kaun|और aur|पर par|कि ki|से se
सवाल sawaal|जवाब jawab|वाला wala|वाले wale|वाली wali|बताइए bataiye|बताइये bataiye|चलाइए chalaiye|दिखाइए dikhaiye|समझाइए samjhaiye|कीजिए kijiye|कीजिये kijiye|करिए kariye|लिए liye|चाहिए chahiye
दिया diya|गया gaya|गई gayi|गयी gayi|गए gaye|गये gaye|हुआ hua|हुई hui|हुए hue|ज़्यादा zyada|ज्यादा zyada|दो do|ठीक theek|सकते sakte|कैसे kaise|नमस्ते namaste|दूसरा doosra|दूसरी doosri|शुरू shuru|शुरु shuru
टेस्ट test|टेस्ट्स tests|टेस्टिंग testing|मॉडल model|माडल model|मॉडल्स models|कोड code|कोडिंग coding|रन run|चेक check|मैथ्स maths|मैथ math|सेफ्टी safety|सेफ़्टी safety|रीजनिंग reasoning|रीज़निंग reasoning
लास्ट last|लेटेस्ट latest|रिसेंट recent|रीसेंट recent|रिजल्ट result|रिज़ल्ट result|रिजल्ट्स results|रिज़ल्ट्स results|स्कोर score|फेल fail|फ़ेल fail|पास pass|पेज page|वेबसाइट website|प्लेटफॉर्म platform|प्लेटफ़ॉर्म platform
क्वेश्चन question|क्वेश्चंस questions|क्वेश्चन्स questions|आंसर answer|आंसर्स answers|एरर error|बग bug|फिक्स fix|फ़िक्स fix|इंप्रूव improve|इम्प्रूव improve|स्टार्ट start|स्टॉप stop|कैंसिल cancel|ओपन open|कनेक्ट connect|यस yes|नो no|ओके ok
प्रॉम्प्ट prompt|प्रॉम्ट prompt|इंजेक्शन injection|इन्जेक्शन injection|हैलुसिनेशन hallucination|हेलुसिनेशन hallucination|साइटेशन citation|साइटेशंस citations|बायस bias|फेयरनेस fairness|फ़ेयरनेस fairness|सिक्योरिटी security|ऑडिट audit|ऑडिटर auditor
जज judge|बेंचमार्क benchmark|ओवरव्यू overview|डैशबोर्ड dashboard|रेड red|टीम team|लैब lab|नॉलेज knowledge|बेस base|इंडियन indian|कल्चर culture|कल्चरल cultural|इंग्लिश english|हिंग्लिश hinglish|लैंग्वेज language
एआई AI|एलएलएम LLM|एपीआई API|की ki|लामा llama|ग्रोक groq|जीपीटी GPT|चैटबॉट chatbot|कस्टमर customer|सपोर्ट support|पाइथन python|पायथन python|जावास्क्रिप्ट javascript|प्रोग्राम program|फंक्शन function|प्रोजेक्ट project|फाइल file|फ़ाइल file
व्हाट what|वॉट what|इज is|इज़ is|द the|हाउ how|माय my|ऑन on|विद with|शो show|न्यू new|प्लीज please|प्लीज़ please|थैंक्स thanks|थैंक thank|यू you|हेलो hello|हैलो hello|रिपोर्ट report|कंपेयर compare|कम्पेयर compare|डिटेल detail|डिटेल्स details
`.trim().split(/[|\n]/).map(p => p.trim().normalize('NFC').split(' ')));

const CONSONANTS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const DOTTED = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', फ: 'f', ड: 'r', ढ: 'rh' }; // with a dot below
const VOWELS = { अ: 'a', आ: 'A', इ: 'i', ई: 'I', उ: 'u', ऊ: 'U', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'a', ऎ: 'e', ऒ: 'o' };
const SIGNS = { 'ा': 'A', 'ि': 'i', 'ी': 'I', 'ु': 'u', 'ू': 'U', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'a', 'ॆ': 'e', 'ॊ': 'o' };
const LONG = { A: ['a', 'aa'], I: ['i', 'ee'], U: ['u', 'oo'] };

function spell(word) {
  // Each unit is a consonant with its vowel. `silent` is the "a" that is not written.
  const units = [];
  for (const c of word) {
    const last = units.at(-1);
    if (CONSONANTS[c]) units.push({ from: c, c: CONSONANTS[c], v: 'a', silent: true });
    else if (VOWELS[c]) units.push({ c: '', v: VOWELS[c] });
    else if (!last) continue;
    else if (c === '\u093c') last.c = DOTTED[last.from] ?? last.c;
    else if (c === '\u094d') Object.assign(last, { v: '', silent: false });
    else if (SIGNS[c]) Object.assign(last, { v: SIGNS[c], silent: false });
    else if (c === 'ं' || c === 'ँ') Object.assign(last, { nasal: true, silent: false });
  }
  // The unwritten "a" is not spoken at the end of a word, nor between two syllables.
  if (units.length > 1 && units.at(-1).silent) units.at(-1).v = '';
  for (let i = units.length - 2; i > 0; i--) {
    if (units[i].silent && units[i - 1].v && units[i + 1].c && units[i + 1].v) units[i].v = '';
  }
  const short = units.filter(u => u.v).length === 1 && !units.at(-1).v; // naam, theek
  return units.map((u, i) => u.c + (LONG[u.v]?.[short ? 1 : 0] ?? u.v) + (u.nasal ? (/^[pbm]/.test(units[i + 1]?.c ?? '') ? 'm' : 'n') : '')).join('');
}

export const toRoman = text => text.normalize('NFC')
  .replace(/[\u0966-\u096f]/g, d => d.charCodeAt(0) - 0x966)
  .replace(/।/g, '.')
  .replace(/[\u0900-\u0963\u0970-\u097f]+/g, w => WORDS.get(w) ?? spell(w));
