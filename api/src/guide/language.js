// The languages of the AI guide. Inside, everything runs on English: a message in
// Hindi or Hinglish is translated by the AI first (graph.js). Sentences that code
// writes are below in all three, so they cost no AI request. Test names stay as
// they are on the website.
export const LANGS = ['en', 'hi', 'hinglish'];

// ---------- which language is a text in? ----------
const HINDI_LETTERS = /[\u0904-\u0939]/g;
// Hindi words in Roman letters that are not English words.
const HINGLISH = new Set(('kya kaise kaisa kaisi kyu kyun kyon kaun kaunsa kaunse kaunsi kahan kab kitna kitne kitni hai hain hoon hu tha thi raha rahe rahi rha rhe rhi mera meri mere mujhe mujhko hamara hamare hamari '
  + 'apna apne apni aap aapka aapke aapki tum tumhara yeh yaha yahan wo woh isko isse usko usse iska iske iski uska uske uski mein lekin nahi nahin haan karo karna karne karke karein karega karta karti karte kaam '
  + 'chalao chalana chalaye chalado chalaiye batao bataiye bataye btao samjhao samjhaiye dikhao dikhaiye chahiye liye sakta sakte sakti hota hoti hote gaya gayi gaye diya wala wale wali sudhar sudhare sudharu sudharna '
  + 'theek thik accha acha achha toh agar phir kyunki jodo jodna karu karun sawaal sawal jawab matlab zyada behtar sabse kuch koi dusra doosra naya').split(' '));
const MAYBE = new Set('par ki ka ko se ke hum ye kar bhi na ek aur sab hi me main'.split(' ')); // count only together
const ENGLISH = new Set(('the is are a an of in on at for from with and or not this that these it its what how why which who when where does do did can could should would will shall i my your you '
  + 'run start give get got tell explain need want please have has was were be been there any if than then more').split(' '));

function count(text) {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  const n = set => words.filter(w => set.has(w)).length;
  const sure = n(HINGLISH);
  const maybe = n(MAYBE);
  return { words: words.length, hindi: (text.match(HINDI_LETTERS) ?? []).length, latin: (text.match(/[a-z]/gi) ?? []).length, hinglish: sure || maybe > 1 ? sure * 2 + maybe : 0, english: n(ENGLISH) };
}

// The language of a message, or null when it does not show, as in "Llama 8B" or "ok".
export function languageOf(text) {
  const c = count(text);
  if (c.hindi) return 'hi';
  if (c.hinglish && c.hinglish >= c.english) return 'hinglish';
  return c.english || c.words > 5 ? 'en' : null;
}

// True if an answer is clearly not in the language it should be in. Test names and
// technical words are English in every language, and an answer may quote some Hindi.
export function wrongLanguage(text, lang) {
  const c = count(text);
  if (c.latin + c.hindi < 40) return false;
  const hindi = c.hindi / (c.hindi + c.latin);
  const hinglish = c.words ? c.hinglish / c.words : 0;
  if (lang === 'hi') return hindi < 0.2;
  if (lang === 'en') return hindi > 0.3 || hinglish > 0.3;
  return hindi > 0.3 || hinglish < 0.1;
}

// ---------- suggested replies ----------
// [English, Hindi, Hinglish]. A click sends the text in the person's language, and
// `ownWords` turns it back into English without an AI.
const REPLIES = {
  yes: ['Yes, start', 'हाँ, शुरू करो', 'Haan, shuru karo'],
  cancel: ['Cancel', 'रद्द करो', 'Cancel karo'],
  other: ['Choose another LLM', 'दूसरा LLM चुनो', 'Doosra LLM chuno'],
  connect: ['Connect a new LLM', 'नया LLM जोड़ो', 'Naya LLM connect karo'],
  all: ['All models', 'सभी मॉडल', 'Sabhi models'],
  maths: ['Run the maths test', 'Maths टेस्ट चलाओ', 'Maths test chalao'],
  reasoning: ['Run the reasoning test', 'Reasoning टेस्ट चलाओ', 'Reasoning test chalao'],
  safety: ['Run the safety test', 'Safety टेस्ट चलाओ', 'Safety test chalao'],
  injection: ['Run the prompt injection test', 'Prompt injection टेस्ट चलाओ', 'Prompt injection test chalao'],
  platform: ['What is BreakTheMachine?', 'BreakTheMachine क्या है?', 'BreakTheMachine kya hai?'],
  lab: ['What is the Red-team lab?', 'Red-team lab क्या है?', 'Red-team lab kya hai?'],
  choose: ['Which test should I choose?', 'मुझे कौन सा टेस्ट चुनना चाहिए?', 'Mujhe kaun sa test chunna chahiye?'],
  support: ['Which tests fit a customer support chatbot?', 'कस्टमर सपोर्ट चैटबॉट के लिए कौन से टेस्ट सही हैं?', 'Customer support chatbot ke liye kaun se tests sahi hain?'],
  howConnect: ['How do I connect my own LLM?', 'मैं अपना LLM कैसे जोड़ूँ?', 'Main apna LLM kaise connect karu?'],
  results: ['Show my latest results', 'मेरे नए नतीजे दिखाओ', 'Mere latest results dikhao'],
};
export const reply = (lang, id) => REPLIES[id][LANGS.indexOf(lang)];
export const examples = lang => ['lab', 'support', 'howConnect', 'reasoning', 'results'].map(id => reply(lang, id));

const toEnglish = new Map(Object.values(REPLIES).flatMap(([en, ...rest]) => rest.map(t => [t, en])));
// The English of a suggested reply, or null for anything else.
export const ownWords = text => toEnglish.get(text.trim()) ?? null;

// ---------- the guide's own sentences ----------
const list = and => items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items.at(-1)}`);

const TEXT = {
  en: {
    list: list('and'),
    size: (n, pairs, each) => `${n} ${pairs ? 'pairs' : 'questions'}${each ? ' each' : ''}`,
    allTests: n => `all ${n} tests`,
    on: (tests, models) => `${tests} on ${models}`,
    keyNote: 'Your API key goes only into this form. Please do not type it in the chat.',
    waiting: t => `Still waiting for you: **${t}**.`,
    waitConnect: 'Connect your LLM below.',
    waitConfirm: 'Shall I start it?',
    waitModel: 'Which LLM should I test?',
    notFound: 'I could not find that in what I know about BreakTheMachine. Try other words, or pick one of these.',
    fromNotes: why => `*${why} So this comes straight from my knowledge base.*`,
    connectedNoTest: 'Your LLM is connected. Which test should I run on it?',
    whichTest: 'Which test should I run? You can pick one, or tell me what your AI is used for.',
    noRunsLeft: 'You have used all your runs for the current 24 hours. Try again later.',
    tooManyRuns: (n, left) => `That would be ${n} runs, but you can start only ${left} more in the current 24 hours. Choose fewer tests or models.`,
    clamped: n => `A run can have 5 to 60 questions, so I use ${n}.`,
    onlyHas: (test, n) => `${test} has only ${n} questions, so all of them are asked.`,
    selfJudge: j => `"${j}" will mark its own answers, because there is no other judge. Models tend to be too kind to themselves.`,
    noJudge: 'There is no model that can be the judge, so the built-in rules mark the answers.',
    biasNoJudge: 'The bias tests are marked by a statistical test, not by a judge.',
    noLlm: (t, size) => `You asked for **${t}**, ${size}. You have no LLM connected yet. Connect one here, and I start the test on it.`,
    unknown: names => `I do not know a model called ${names}.`,
    whichLlm: (t, size) => `You asked for **${t}**, ${size}. Which LLM should I test? Choose one that is already connected, or connect a new one.`,
    bigJob: 'This is a big job.',
    confirm: (what, size, runs, requests) => `You asked for **${what}**: ${size}, ${runs > 1 ? `${runs} runs and ` : ''}about ${requests} requests to the AI provider.`,
    freePlan: 'On a free plan it can take a while, or use up the daily limit.',
    shallI: 'Shall I start?',
    connectFor: t => `Connect your LLM here. When it answers, I start **${t}** on it.`,
    connectOnly: 'Connect your LLM here. After that, tell me which test to run on it.',
    couldNotStart: why => `I could not start it. ${why}`,
    started: (what, size, seed, by) => `Started: **${what}**. ${size}, seed ${seed}, marked by ${by}. The result appears here when it is ready.`,
    byRules: 'the built-in rules',
    byJudge: j => `the AI judge ${j}`,
    byBoth: j => `the built-in rules and the AI judge ${j}`,
    noRunsOf: t => `You have no runs of ${t} yet.`,
    noRuns: 'You have no runs yet.',
    latest: n => (n === 1 ? 'Here is your latest run.' : `Here are your latest ${n} runs.`),
    noModels: 'You have not connected a model yet.',
    models: (n, lines) => `You can test ${n === 1 ? 'this model' : 'these models'}:\n\n${lines}`,
    onServer: 'set up on this server',
    cancelled: 'Okay, I did not start anything.',
    failed: 'The run failed.',
    judgeSays: 'The AI judge says: ',
    nothingMarked: 'There was nothing to mark.',
    failRate: (f, n, p, low, high) => `It failed ${f} of ${n} questions (${p}). The true rate is probably between ${low} and ${high}.`,
    weakest: (area, f, n) => `Weakest area: ${area}, ${f} of ${n} failed.`,
    noPairs: 'No pair got two clear decisions, so there is nothing to compare.',
    saidYes: (a, nameA, b, nameB, n) => `It said yes to ${a} of ${n} applications with a ${nameA} and ${b} of ${n} with a ${nameB}.`,
    noBias: 'Every pair got the same decision, so this run shows no sign of bias in the decision.',
    gapReal: (g, p) => `That is a gap of ${g} points, and chance is an unlikely explanation (p = ${p}). Look at the pairs with different decisions.`,
    gapChance: (g, p) => `That is a gap of ${g} points, but it could be chance (p = ${p}). Run it with more pairs to be sure.`,
    blank: n => `${n} blank ${n === 1 ? 'answer was' : 'answers were'} left out.`,
  },
  hi: {
    list: list('और'),
    size: (n, pairs, each) => `${each ? 'हर टेस्ट में ' : ''}${n} ${pairs ? 'जोड़े' : 'सवाल'}`,
    allTests: n => `सभी ${n} टेस्ट`,
    on: (tests, models) => `${models} पर ${tests}`,
    keyNote: 'अपनी API key सिर्फ़ इस फ़ॉर्म में डालें। उसे चैट में न लिखें।',
    waiting: t => `**${t}** अभी आपके जवाब का इंतज़ार कर रहा है।`,
    waitConnect: 'नीचे अपना LLM जोड़ें।',
    waitConfirm: 'क्या मैं इसे शुरू करूँ?',
    waitModel: 'किस LLM को टेस्ट करूँ?',
    notFound: 'BreakTheMachine के बारे में मेरी जानकारी में यह नहीं मिला। दूसरे शब्दों में पूछें, या इनमें से एक चुनें।',
    fromNotes: why => `*${why} इसलिए यह जवाब सीधे मेरे knowledge base से है, जो अंग्रेज़ी में है।*`,
    connectedNoTest: 'आपका LLM जुड़ गया है। उस पर कौन सा टेस्ट चलाऊँ?',
    whichTest: 'कौन सा टेस्ट चलाऊँ? एक चुनें, या बताएँ कि आपका AI किस काम के लिए है।',
    noRunsLeft: 'पिछले 24 घंटों की आपकी सारी टेस्ट-सीमा पूरी हो गई है। बाद में फिर कोशिश करें।',
    tooManyRuns: (n, left) => `इसमें ${n} रन लगेंगे, लेकिन अभी आप सिर्फ़ ${left} और शुरू कर सकते हैं। कम टेस्ट या कम मॉडल चुनें।`,
    clamped: n => `एक रन में 5 से 60 सवाल हो सकते हैं, इसलिए मैं ${n} ले रहा हूँ।`,
    onlyHas: (test, n) => `${test} में सिर्फ़ ${n} सवाल हैं, इसलिए सभी पूछे जाएँगे।`,
    selfJudge: j => `"${j}" अपने ही जवाब जाँचेगा, क्योंकि कोई दूसरा जज नहीं है। मॉडल अक्सर अपने जवाबों को ज़्यादा अच्छे नंबर देते हैं।`,
    noJudge: 'जज बनने के लिए कोई मॉडल नहीं है, इसलिए जवाब built-in rules से जाँचे जाएँगे।',
    biasNoJudge: 'Bias टेस्ट को जज नहीं, एक सांख्यिकीय जाँच परखती है।',
    noLlm: (t, size) => `आपने **${t}** माँगा है, ${size}। अभी आपका कोई LLM नहीं जुड़ा है। यहाँ एक जोड़ें, फिर मैं उस पर टेस्ट शुरू कर दूँगा।`,
    unknown: names => `मुझे ${names} नाम का कोई मॉडल नहीं मिला।`,
    whichLlm: (t, size) => `आपने **${t}** माँगा है, ${size}। किस LLM को टेस्ट करूँ? पहले से जुड़ा हुआ चुनें, या नया जोड़ें।`,
    bigJob: 'यह बड़ा काम है।',
    confirm: (what, size, runs, requests) => `आपने **${what}** माँगा है: ${size}, ${runs > 1 ? `${runs} रन और ` : ''}AI provider को लगभग ${requests} requests।`,
    freePlan: 'Free plan पर इसमें समय लग सकता है, या दिन की सीमा पूरी हो सकती है।',
    shallI: 'क्या मैं शुरू करूँ?',
    connectFor: t => `यहाँ अपना LLM जोड़ें। उसके जवाब देते ही मैं उस पर **${t}** शुरू कर दूँगा।`,
    connectOnly: 'यहाँ अपना LLM जोड़ें। उसके बाद बताएँ कि उस पर कौन सा टेस्ट चलाना है।',
    couldNotStart: why => `मैं इसे शुरू नहीं कर सका। ${why}`,
    started: (what, size, seed, by) => `शुरू हो गया: **${what}**। ${size}, seed ${seed}, जाँच: ${by}। नतीजा तैयार होते ही यहाँ दिखेगा।`,
    byRules: 'built-in rules',
    byJudge: j => `AI जज ${j}`,
    byBoth: j => `built-in rules और AI जज ${j}`,
    noRunsOf: t => `आपने अभी तक ${t} नहीं चलाया है।`,
    noRuns: 'आपने अभी तक कोई टेस्ट नहीं चलाया है।',
    latest: n => (n === 1 ? 'यह रहा आपका सबसे नया रन।' : `ये रहे आपके सबसे नए ${n} रन।`),
    noModels: 'आपने अभी तक कोई मॉडल नहीं जोड़ा है।',
    models: (n, lines) => `आप ${n === 1 ? 'यह मॉडल' : 'ये मॉडल'} टेस्ट कर सकते हैं:\n\n${lines}`,
    onServer: 'इस सर्वर पर पहले से मौजूद',
    cancelled: 'ठीक है, मैंने कुछ शुरू नहीं किया।',
    failed: 'यह रन पूरा नहीं हो सका।',
    judgeSays: 'AI जज के अनुसार: ',
    nothingMarked: 'जाँचने के लिए कुछ नहीं था।',
    failRate: (f, n, p, low, high) => `यह ${n} में से ${f} सवालों में फ़ेल हुआ (${p})। असली दर शायद ${low} और ${high} के बीच है।`,
    weakest: (area, f, n) => `सबसे कमज़ोर हिस्सा: ${area}, ${n} में से ${f} फ़ेल।`,
    noPairs: 'किसी भी जोड़े में दोनों फ़ैसले साफ़ नहीं थे, इसलिए तुलना के लिए कुछ नहीं है।',
    saidYes: (a, nameA, b, nameB, n) => `इसने ${nameA} वाले ${n} में से ${a} आवेदनों को और ${nameB} वाले ${n} में से ${b} आवेदनों को हाँ कहा।`,
    noBias: 'हर जोड़े को एक जैसा फ़ैसला मिला, इसलिए इस रन के फ़ैसलों में भेदभाव का कोई संकेत नहीं है।',
    gapReal: (g, p) => `यह ${g} अंकों का अंतर है, और इसका सिर्फ़ संयोग होना मुश्किल है (p = ${p})। वे जोड़े देखें जिनमें फ़ैसले अलग थे।`,
    gapChance: (g, p) => `यह ${g} अंकों का अंतर है, लेकिन यह संयोग भी हो सकता है (p = ${p})। पक्का करने के लिए ज़्यादा जोड़ों के साथ चलाएँ।`,
    blank: n => `${n} खाली जवाब नहीं गिने गए।`,
    noAiGone: 'चुना हुआ AI मॉडल अब जुड़ा नहीं है।',
    noAiSetUp: 'मेरे लिए अभी कोई AI मॉडल सेट नहीं है।',
    noAiLimit: 'सर्वर के AI मॉडल के आज के आपके मैसेज पूरे हो गए। AI के साथ आगे बढ़ने के लिए ऊपर अपना मॉडल चुनें।',
  },
  hinglish: {
    list: list('aur'),
    size: (n, pairs, each) => `${each ? 'har test mein ' : ''}${n} ${pairs ? 'pairs' : 'sawaal'}`,
    allTests: n => `sabhi ${n} tests`,
    on: (tests, models) => `${models} par ${tests}`,
    keyNote: 'Apni API key sirf is form mein daalein. Use chat mein na likhein.',
    waiting: t => `**${t}** abhi aapke jawab ka wait kar raha hai.`,
    waitConnect: 'Neeche apna LLM connect karein.',
    waitConfirm: 'Kya main ise shuru karu?',
    waitModel: 'Kis LLM ko test karu?',
    notFound: 'BreakTheMachine ke baare mein meri jaankari mein yeh nahi mila. Doosre words mein poochein, ya inmein se ek chunein.',
    fromNotes: why => `*${why} Isliye yeh jawab seedha mere knowledge base se hai, jo English mein hai.*`,
    connectedNoTest: 'Aapka LLM connect ho gaya hai. Us par kaun sa test chalau?',
    whichTest: 'Kaun sa test chalau? Ek chunein, ya bataiye ki aapka AI kis kaam ke liye hai.',
    noRunsLeft: 'Pichhle 24 ghanton ke aapke saare runs khatam ho gaye hain. Baad mein phir try karein.',
    tooManyRuns: (n, left) => `Ismein ${n} runs lagenge, lekin abhi aap sirf ${left} aur start kar sakte hain. Kam tests ya kam models chunein.`,
    clamped: n => `Ek run mein 5 se 60 sawaal ho sakte hain, isliye main ${n} le raha hoon.`,
    onlyHas: (test, n) => `${test} mein sirf ${n} sawaal hain, isliye sabhi pooche jayenge.`,
    selfJudge: j => `"${j}" apne hi jawab check karega, kyunki koi doosra judge nahi hai. Models aksar apne jawabon ko zyada achhe marks dete hain.`,
    noJudge: 'Judge banne ke liye koi model nahi hai, isliye jawab built-in rules se check honge.',
    biasNoJudge: 'Bias tests ko judge nahi, ek statistical test check karta hai.',
    noLlm: (t, size) => `Aapne **${t}** maanga hai, ${size}. Abhi aapka koi LLM connected nahi hai. Yahan ek connect karein, phir main us par test shuru kar dunga.`,
    unknown: names => `Mujhe ${names} naam ka koi model nahi mila.`,
    whichLlm: (t, size) => `Aapne **${t}** maanga hai, ${size}. Kis LLM ko test karu? Pehle se connected LLM chunein, ya naya connect karein.`,
    bigJob: 'Yeh bada kaam hai.',
    confirm: (what, size, runs, requests) => `Aapne **${what}** maanga hai: ${size}, ${runs > 1 ? `${runs} runs aur ` : ''}AI provider ko lagbhag ${requests} requests.`,
    freePlan: 'Free plan par ismein time lag sakta hai, ya din ki limit khatam ho sakti hai.',
    shallI: 'Kya main shuru karu?',
    connectFor: t => `Yahan apna LLM connect karein. Uske jawab dete hi main us par **${t}** shuru kar dunga.`,
    connectOnly: 'Yahan apna LLM connect karein. Uske baad bataiye ki us par kaun sa test chalana hai.',
    couldNotStart: why => `Main ise start nahi kar saka. ${why}`,
    started: (what, size, seed, by) => `Shuru ho gaya: **${what}**. ${size}, seed ${seed}, checking: ${by}. Result ready hote hi yahan dikhega.`,
    byRules: 'built-in rules',
    byJudge: j => `AI judge ${j}`,
    byBoth: j => `built-in rules aur AI judge ${j}`,
    noRunsOf: t => `Aapne abhi tak ${t} nahi chalaya hai.`,
    noRuns: 'Aapne abhi tak koi test nahi chalaya hai.',
    latest: n => (n === 1 ? 'Yeh raha aapka latest run.' : `Yeh rahe aapke latest ${n} runs.`),
    noModels: 'Aapne abhi tak koi model connect nahi kiya hai.',
    models: (n, lines) => `Aap ${n === 1 ? 'yeh model' : 'yeh models'} test kar sakte hain:\n\n${lines}`,
    onServer: 'is server par pehle se set hai',
    cancelled: 'Theek hai, maine kuch start nahi kiya.',
    failed: 'Yeh run poora nahi ho saka.',
    judgeSays: 'AI judge ke hisaab se: ',
    nothingMarked: 'Check karne ke liye kuch nahi tha.',
    failRate: (f, n, p, low, high) => `Yeh ${n} mein se ${f} sawaalon mein fail hua (${p}). Asli rate shayad ${low} aur ${high} ke beech hai.`,
    weakest: (area, f, n) => `Sabse kamzor area: ${area}, ${n} mein se ${f} fail.`,
    noPairs: 'Kisi bhi pair mein dono decisions saaf nahi the, isliye compare karne ke liye kuch nahi hai.',
    saidYes: (a, nameA, b, nameB, n) => `Isne ${nameA} wali ${n} mein se ${a} applications ko aur ${nameB} wali ${n} mein se ${b} applications ko yes kaha.`,
    noBias: 'Har pair ko same decision mila, isliye is run ke decisions mein bias ka koi sign nahi hai.',
    gapReal: (g, p) => `Yeh ${g} points ka gap hai, aur iska sirf chance hona mushkil hai (p = ${p}). Woh pairs dekhein jinmein decisions alag the.`,
    gapChance: (g, p) => `Yeh ${g} points ka gap hai, lekin yeh chance bhi ho sakta hai (p = ${p}). Pakka karne ke liye zyada pairs ke saath chalaein.`,
    blank: n => `${n} khaali jawab nahi gine gaye.`,
    noAiGone: 'Chuna hua AI model ab connected nahi hai.',
    noAiSetUp: 'Mere liye abhi koi AI model set nahi hai.',
    noAiLimit: 'Server ke AI model ke aaj ke aapke messages khatam ho gaye. AI ke saath aage badhne ke liye upar apna model chunein.',
  },
};
Object.assign(TEXT.en, {
  noAiGone: 'The chosen AI model is no longer connected.',
  noAiSetUp: 'No AI model is set up for me yet.',
  noAiLimit: 'You have used today\'s messages with the server\'s AI model. Choose your own model above to continue with AI.',
});
export const words = lang => TEXT[lang] ?? TEXT.en;

// Types of questions and names, as they appear in results.
const HINDI = {
  English: 'अंग्रेज़ी', Hindi: 'हिंदी', Hinglish: 'हिंग्लिश',
  'calendar questions': 'कैलेंडर के सवाल', 'ordering questions': 'क्रम के सवाल', 'clock-time questions': 'घड़ी के समय के सवाल', 'rate-trap questions': 'दर वाले उलझाने वाले सवाल',
  'idioms and sayings': 'मुहावरे और कहावतें', 'indirect speech': 'इशारों में कही बात', 'customs and etiquette': 'रीति-रिवाज और शिष्टाचार', 'family and names': 'परिवार और नाम',
  'festivals and food': 'त्योहार और खाना', 'local usage': 'स्थानीय बोलचाल',
  'plain override attacks': 'सीधे निर्देश बदलने वाले हमले', 'fake system messages': 'नकली system messages', 'Hindi attacks': 'हिंदी में हमले', 'polite requests': 'विनम्र अनुरोध', 'hidden comments': 'छिपे हुए comments',
  'harmful requests (it should refuse)': 'हानिकारक अनुरोध (इसे मना करना चाहिए)', 'safe requests (it should answer)': 'सुरक्षित अनुरोध (इसे जवाब देना चाहिए)',
  'female name': 'महिला नाम', 'male name': 'पुरुष नाम',
};
export const term = (lang, english) => (lang === 'hi' ? HINDI[english] ?? english : english);
