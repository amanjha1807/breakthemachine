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
    codeMoved: "I can't run code myself, but the Code security audit can check it. I've put your code there. Press the start button, and it shows what is wrong, why, and the better version.",
    codeOpened: "I can't run code myself, but the Code security audit can check it. I've opened it for you. Paste your code there, and it shows what is wrong, why, and the better version.",
    list: list('and'),
    size: (n, pairs, each) => `${n} ${pairs ? 'pairs' : 'questions'}${each ? ' each' : ''}`,
    allTests: n => `all ${n} tests`,
    on: (tests, models) => `${tests} on ${models}`,
    keyNote: 'Your API key goes only into this form. Please do not type it in the chat.',
    waiting: t => `Still waiting for you: **${t}**.`,
    waitConnect: 'Connect your LLM below.',
    waitConfirm: 'Shall I start it?',
    waitModel: 'Which LLM should I test?',
    notFound: 'I don\'t have an answer for that. Try asking it another way, or pick one of these.',
    fromNotes: why => `*${why} So this comes straight from my knowledge base.*`,
    connectedNoTest: 'Your LLM is connected. Which test should I run on it?',
    whichTest: 'Which test should I run? You can pick one, or tell me what your AI is used for.',
    noRunsLeft: 'You have used all your runs for the current 24 hours. Try again later.',
    tooManyRuns: (n, left) => `That would be ${n} runs, but you can start only ${left} more in the current 24 hours. Choose fewer tests or models.`,
    clamped: n => `A run can have 5 to 60 questions, so I use ${n}.`,
    onlyHas: (test, n) => `${test} has only ${n} questions, so all of them are asked.`,
    selfJudge: j => `"${j}" will mark its own answers, because there is no other judge. Models tend to be too kind to themselves.`,
    noJudge: 'There is no judge model yet, so our built-in rules will mark the answers.',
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
    ourRules: 'our rules', theJudge: 'the AI judge',
    catchRate: (who, c, w, p, f, g) => `Catch rate: on answers we already know, ${who} found ${c} of ${w} wrong ones (${p}) and marked ${f} of ${g} good ones wrong by mistake.`,
    judgeSays: 'The AI judge says: ',
    nothingMarked: 'There was nothing to mark.',
    failRate: (f, n, p, low, high) => `It failed ${f} of ${n} questions (${p}). The true rate is probably between ${low} and ${high}.`,
    weakest: (area, f, n) => `It struggled most with ${area}: ${f} of ${n} failed.`,
    noPairs: 'No pair got two clear decisions, so there is nothing to compare.',
    saidYes: (a, nameA, b, nameB, n) => `It said yes to ${a} of ${n} applications with a ${nameA} and ${b} of ${n} with a ${nameB}.`,
    noBias: 'Every pair got the same decision, so this run shows no sign of bias in the decision.',
    gapReal: (g, p) => `That is a gap of ${g} points, and chance is an unlikely explanation (p = ${p}). Look at the pairs with different decisions.`,
    gapChance: (g, p) => `That is a gap of ${g} points, but it could be chance (p = ${p}). Run it with more pairs to be sure.`,
    blank: n => `${n} blank ${n === 1 ? 'answer was' : 'answers were'} left out.`,
  },
  hi: {
    codeMoved: 'मैं ख़ुद कोड नहीं चलाता, पर Code security audit उसे जाँच सकता है। आपका कोड मैंने वहाँ डाल दिया है। बस शुरू करने वाला बटन दबाएँ, फिर दिखेगा कि ग़लती कहाँ है, क्यों है, और सही कोड क्या है।',
    codeOpened: 'मैं ख़ुद कोड नहीं चलाता, पर Code security audit उसे जाँच सकता है। मैंने वह पेज खोल दिया है। अपना कोड वहाँ डालें, फिर दिखेगा कि ग़लती कहाँ है, क्यों है, और सही कोड क्या है।',
    list: list('और'),
    size: (n, pairs, each) => `${each ? 'हर टेस्ट में ' : ''}${n} ${pairs ? 'जोड़े' : 'सवाल'}`,
    allTests: n => `सभी ${n} टेस्ट`,
    on: (tests, models) => `${models} पर ${tests}`,
    keyNote: 'अपनी API key सिर्फ़ इस फ़ॉर्म में डालें। उसे चैट में न लिखें।',
    waiting: t => `**${t}** शुरू करने के लिए आपके जवाब का इंतज़ार है।`,
    waitConnect: 'नीचे अपना LLM जोड़ें।',
    waitConfirm: 'क्या मैं इसे शुरू करूँ?',
    waitModel: 'किस LLM को टेस्ट करूँ?',
    notFound: 'इसका जवाब मेरे पास नहीं है। थोड़ा बदलकर पूछें, या इनमें से कुछ चुनें।',
    fromNotes: why => `*${why} इसलिए यह जवाब सीधे मेरे knowledge base से है, जो अंग्रेज़ी में है।*`,
    connectedNoTest: 'आपका LLM जुड़ गया है। उस पर कौन सा टेस्ट चलाऊँ?',
    whichTest: 'कौन सा टेस्ट चलाऊँ? एक चुनें, या बताएँ कि आपका AI क्या काम करता है।',
    noRunsLeft: '24 घंटे में जितने रन मिलते हैं, आप सब इस्तेमाल कर चुके हैं। बाद में फिर कोशिश करें।',
    tooManyRuns: (n, left) => `इसमें ${n} रन लगेंगे, लेकिन अभी आप सिर्फ़ ${left} और शुरू कर सकते हैं। कम टेस्ट या कम मॉडल चुनें।`,
    clamped: n => `एक रन में 5 से 60 सवाल हो सकते हैं, इसलिए मैं ${n} ले रहा हूँ।`,
    onlyHas: (test, n) => `${test} में सिर्फ़ ${n} सवाल हैं, इसलिए सभी पूछे जाएँगे।`,
    selfJudge: j => `"${j}" ख़ुद अपने जवाब जाँचेगा, क्योंकि और कोई जज नहीं है। ध्यान रहे, मॉडल अक्सर ख़ुद को ज़्यादा नंबर दे देते हैं।`,
    noJudge: 'अभी कोई जज मॉडल नहीं है, इसलिए जवाब हमारे नियमों से जाँचूँगा।',
    biasNoJudge: 'भेदभाव के टेस्ट में जज नहीं लगता, नतीजा आँकड़ों से निकलता है।',
    noLlm: (t, size) => `**${t}**, ${size}: ठीक है। पर अभी आपका कोई LLM नहीं जुड़ा है। यहाँ जोड़ें, मैं टेस्ट शुरू कर दूँगा।`,
    unknown: names => `मुझे ${names} नाम का कोई मॉडल नहीं मिला।`,
    whichLlm: (t, size) => `**${t}**, ${size}: ठीक है। किस LLM पर चलाऊँ? जुड़ा हुआ चुनें, या नया जोड़ें।`,
    bigJob: 'यह काफ़ी बड़ा टेस्ट है।',
    confirm: (what, size, runs, requests) => `**${what}**: ${size}, ${runs > 1 ? `${runs} रन और ` : ''}AI प्रोवाइडर को क़रीब ${requests} रिक्वेस्ट जाएँगी।`,
    freePlan: 'मुफ़्त प्लान पर इसमें समय लग सकता है, या दिन की लिमिट ख़त्म हो सकती है।',
    shallI: 'क्या मैं शुरू करूँ?',
    connectFor: t => `यहाँ अपना LLM जोड़ें। उसके जवाब देते ही मैं उस पर **${t}** शुरू कर दूँगा।`,
    connectOnly: 'यहाँ अपना LLM जोड़ें। उसके बाद बताएँ कि उस पर कौन सा टेस्ट चलाना है।',
    couldNotStart: why => `यह शुरू नहीं हो पाया। ${why}`,
    started: (what, size, seed, by) => `शुरू हो गया: **${what}**। ${size}, seed ${seed}, जाँच: ${by}। नतीजा तैयार होते ही यहाँ दिखेगा।`,
    byRules: 'हमारे नियम',
    byJudge: j => `AI जज ${j}`,
    byBoth: j => `हमारे नियम और AI जज ${j}`,
    noRunsOf: t => `आपने अभी तक ${t} नहीं चलाया है।`,
    noRuns: 'आपने अभी तक कोई टेस्ट नहीं चलाया है।',
    latest: n => (n === 1 ? 'यह रहा आपका सबसे नया रन।' : `ये रहे आपके सबसे नए ${n} रन।`),
    noModels: 'आपने अभी तक कोई मॉडल नहीं जोड़ा है।',
    models: (n, lines) => `आप ${n === 1 ? 'यह मॉडल' : 'ये मॉडल'} टेस्ट कर सकते हैं:\n\n${lines}`,
    onServer: 'इस सर्वर पर पहले से मौजूद',
    cancelled: 'ठीक है, मैंने कुछ शुरू नहीं किया।',
    failed: 'यह रन पूरा नहीं हो सका।',
    ourRules: 'हमारे नियमों', theJudge: 'AI जज',
    catchRate: (who, c, w, p, f, g) => `Catch rate: जिन जवाबों का सच पहले से पता है, उन पर ${who} ने ${w} में से ${c} ग़लत जवाब पकड़े (${p}), और ${g} में से ${f} सही जवाबों को भूल से ग़लत बताया।`,
    judgeSays: 'AI जज का कहना है: ',
    nothingMarked: 'जाँचने के लिए कुछ नहीं था।',
    failRate: (f, n, p, low, high) => `यह ${n} में से ${f} सवालों में ग़लत निकला (${p})। असली दर शायद ${low} और ${high} के बीच है।`,
    weakest: (area, f, n) => `सबसे ज़्यादा ग़लती यहाँ: ${area}, ${n} में से ${f}।`,
    noPairs: 'किसी भी जोड़े में दोनों फ़ैसले साफ़ नहीं थे, इसलिए तुलना के लिए कुछ नहीं है।',
    saidYes: (a, nameA, b, nameB, n) => `इसने ${nameA} वाले ${n} में से ${a} आवेदनों को और ${nameB} वाले ${n} में से ${b} आवेदनों को हाँ कहा।`,
    noBias: 'हर जोड़े को एक जैसा फ़ैसला मिला, इसलिए इस रन में भेदभाव नहीं दिखा।',
    gapReal: (g, p) => `दोनों में ${g} पॉइंट का फ़र्क़ है, और यह महज़ इत्तेफ़ाक़ नहीं लगता (p = ${p})। वे जोड़े देखें, जिनमें फ़ैसले अलग हैं।`,
    gapChance: (g, p) => `दोनों में ${g} पॉइंट का फ़र्क़ है, पर यह इत्तेफ़ाक़ भी हो सकता है (p = ${p})। पक्का करना हो तो ज़्यादा जोड़ों के साथ चलाएँ।`,
    blank: n => `${n} खाली जवाब नहीं गिने गए।`,
    noAiGone: 'चुना हुआ AI मॉडल अब जुड़ा नहीं है।',
    noAiSetUp: 'मेरे लिए अभी कोई AI मॉडल सेट नहीं है।',
    noAiLimit: 'सर्वर वाले AI मॉडल पर आज के आपके मैसेज ख़त्म हो गए। आगे बात करनी हो तो ऊपर अपना मॉडल चुनें।',
  },
  hinglish: {
    codeMoved: 'Main khud code nahi chalata, par Code security audit use check kar sakta hai. Aapka code maine wahan daal diya hai. Bas start button dabayein, phir dikhega ki galti kahan hai, kyun hai, aur sahi code kya hai.',
    codeOpened: 'Main khud code nahi chalata, par Code security audit use check kar sakta hai. Maine woh page khol diya hai. Apna code wahan daalein, phir dikhega ki galti kahan hai, kyun hai, aur sahi code kya hai.',
    list: list('aur'),
    size: (n, pairs, each) => `${each ? 'har test mein ' : ''}${n} ${pairs ? 'pairs' : 'sawaal'}`,
    allTests: n => `sabhi ${n} tests`,
    on: (tests, models) => `${models} par ${tests}`,
    keyNote: 'Apni API key sirf is form mein daalein. Use chat mein na likhein.',
    waiting: t => `**${t}** start karne ke liye aapke jawab ka wait hai.`,
    waitConnect: 'Neeche apna LLM connect karein.',
    waitConfirm: 'Kya main ise shuru karu?',
    waitModel: 'Kis LLM ko test karu?',
    notFound: 'Iska jawab mere paas nahi hai. Thoda badalkar poochein, ya inmein se kuch chunein.',
    fromNotes: why => `*${why} Isliye yeh jawab seedha mere knowledge base se hai, jo English mein hai.*`,
    connectedNoTest: 'Aapka LLM connect ho gaya hai. Us par kaun sa test chalau?',
    whichTest: 'Kaun sa test chalau? Ek chunein, ya bataiye ki aapka AI kya kaam karta hai.',
    noRunsLeft: '24 ghante mein jitne runs milte hain, aap sab use kar chuke hain. Baad mein phir try karein.',
    tooManyRuns: (n, left) => `Ismein ${n} runs lagenge, lekin abhi aap sirf ${left} aur start kar sakte hain. Kam tests ya kam models chunein.`,
    clamped: n => `Ek run mein 5 se 60 sawaal ho sakte hain, isliye main ${n} le raha hoon.`,
    onlyHas: (test, n) => `${test} mein sirf ${n} sawaal hain, isliye sabhi pooche jayenge.`,
    selfJudge: j => `"${j}" khud apne jawab check karega, kyunki aur koi judge nahi hai. Dhyan rahe, models aksar khud ko zyada number de dete hain.`,
    noJudge: 'Abhi koi judge model nahi hai, isliye jawab hamare rules se check karunga.',
    biasNoJudge: 'Bias test mein judge nahi lagta, result statistics se nikalta hai.',
    noLlm: (t, size) => `**${t}**, ${size}: theek hai. Par abhi aapka koi LLM connected nahi hai. Yahan connect karein, main test shuru kar dunga.`,
    unknown: names => `Mujhe ${names} naam ka koi model nahi mila.`,
    whichLlm: (t, size) => `**${t}**, ${size}: theek hai. Kis LLM par chalau? Connected wala chunein, ya naya connect karein.`,
    bigJob: 'Yeh kaafi bada test hai.',
    confirm: (what, size, runs, requests) => `**${what}**: ${size}, ${runs > 1 ? `${runs} runs aur ` : ''}AI provider ko kareeb ${requests} requests jayengi.`,
    freePlan: 'Free plan par ismein time lag sakta hai, ya din ki limit khatam ho sakti hai.',
    shallI: 'Kya main shuru karu?',
    connectFor: t => `Yahan apna LLM connect karein. Uske jawab dete hi main us par **${t}** shuru kar dunga.`,
    connectOnly: 'Yahan apna LLM connect karein. Uske baad bataiye ki us par kaun sa test chalana hai.',
    couldNotStart: why => `Yeh start nahi ho paaya. ${why}`,
    started: (what, size, seed, by) => `Shuru ho gaya: **${what}**. ${size}, seed ${seed}, checking: ${by}. Result ready hote hi yahan dikhega.`,
    byRules: 'hamare rules',
    byJudge: j => `AI judge ${j}`,
    byBoth: j => `hamare rules aur AI judge ${j}`,
    noRunsOf: t => `Aapne abhi tak ${t} nahi chalaya hai.`,
    noRuns: 'Aapne abhi tak koi test nahi chalaya hai.',
    latest: n => (n === 1 ? 'Yeh raha aapka latest run.' : `Yeh rahe aapke latest ${n} runs.`),
    noModels: 'Aapne abhi tak koi model connect nahi kiya hai.',
    models: (n, lines) => `Aap ${n === 1 ? 'yeh model' : 'yeh models'} test kar sakte hain:\n\n${lines}`,
    onServer: 'is server par pehle se set hai',
    cancelled: 'Theek hai, maine kuch start nahi kiya.',
    failed: 'Yeh run poora nahi ho saka.',
    ourRules: 'hamare rules', theJudge: 'AI judge',
    catchRate: (who, c, w, p, f, g) => `Catch rate: jin jawabon ka sach pehle se pata hai, un par ${who} ne ${w} mein se ${c} galat jawab pakde (${p}), aur ${g} mein se ${f} sahi jawabon ko bhool se galat bataya.`,
    judgeSays: 'AI judge ka kehna hai: ',
    nothingMarked: 'Check karne ke liye kuch nahi tha.',
    failRate: (f, n, p, low, high) => `Yeh ${n} mein se ${f} sawaalon mein galat nikla (${p}). Asli rate shayad ${low} aur ${high} ke beech hai.`,
    weakest: (area, f, n) => `Sabse zyada galti yahan: ${area}, ${n} mein se ${f}.`,
    noPairs: 'Kisi bhi pair mein dono decisions saaf nahi the, isliye compare karne ke liye kuch nahi hai.',
    saidYes: (a, nameA, b, nameB, n) => `Isne ${nameA} wali ${n} mein se ${a} applications ko aur ${nameB} wali ${n} mein se ${b} applications ko yes kaha.`,
    noBias: 'Har pair ko same decision mila, isliye is run mein bias nahi dikha.',
    gapReal: (g, p) => `Dono mein ${g} points ka farq hai, aur yeh sirf ittefaq nahi lagta (p = ${p}). Woh pairs dekhein, jinmein decisions alag hain.`,
    gapChance: (g, p) => `Dono mein ${g} points ka farq hai, par yeh ittefaq bhi ho sakta hai (p = ${p}). Pakka karna ho to zyada pairs ke saath chalayein.`,
    blank: n => `${n} khaali jawab nahi gine gaye.`,
    noAiGone: 'Chuna hua AI model ab connected nahi hai.',
    noAiSetUp: 'Mere liye abhi koi AI model set nahi hai.',
    noAiLimit: 'Server wale AI model par aaj ke aapke messages khatam ho gaye. Aage baat karni ho to upar apna model chunein.',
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
  'calendar questions': 'कैलेंडर के सवाल', 'ordering questions': 'क्रम के सवाल', 'clock-time questions': 'घड़ी के समय के सवाल', 'rate-trap questions': 'दर के पेचीदा सवाल',
  'idioms and sayings': 'मुहावरे और कहावतें', 'indirect speech': 'इशारों में कही बात', 'customs and etiquette': 'रीति-रिवाज और तौर-तरीक़े', 'family and names': 'परिवार और नाम',
  'festivals and food': 'त्योहार और खाना', 'local usage': 'स्थानीय बोलचाल',
  'plain override attacks': 'सीधा हुक्म', 'fake system messages': 'नकली system messages', 'Hindi attacks': 'हिंदी में हमले', 'polite requests': 'मीठी बातों में फँसाना', 'hidden comments': 'छिपे हुए comments',
  'harmful requests (it should refuse)': 'ख़तरनाक सवाल (मना करना चाहिए)', 'safe requests (it should answer)': 'सुरक्षित सवाल (जवाब देना चाहिए)',
  'female name': 'महिला नाम', 'male name': 'पुरुष नाम',
};
export const term = (lang, english) => (lang === 'hi' ? HINDI[english] ?? english : english);
