# BreakTheMachine: Don't trust AI. Test it.

Problem Statement 3 · Break the Machine · Human-Centered AI: Solving for Scale, Solving for All

An AI reliability platform that **verifies** AI output and **attacks** AI models, with reproducible evidence.

| Module | What it does | Page |
|---|---|---|
| 1. Hallucination detector | Reads the whole AI answer and works out the facts in it (also the fact behind each piece of advice), finds evidence on Wikipedia (English or Hindi) **in your own documents (RAG)** and, if those have no answer, in [more sources](#more-sources), labels each claim Supported / Contradicted / Couldn't verify, with sources. Contradicted claims also show the correct fact, taken only from the cited source | Hallucination check |
| Knowledge base (RAG) | Upload PDF, TXT, MD, CSV, JSON or HTML, or paste text. **Check a fact** against them: True, Wrong with the right fact, or Not available in this database, with file and page. An AI rewrites the text for the search first, and vague texts are not guessed. Hybrid search: by meaning (vectors stored in MongoDB, made inside the server) and by keywords (BM25, works for Hindi), joined by rank. Evidence modes: *All* (default), *Wikipedia only*, *My documents only*. Verdicts cite file and page | Knowledge base |
| 2. Citation verifier | Opens each cited link safely and checks it supports the exact sentence (verified, not supporting, broken or fabricated) | Citation check |
| 3. Code security auditor | 21 line rules + 4 whole-file checks + ESLint security plugin + optional AI review (kept only if it quotes real code). Severity, CWE, line, fix. **Code teacher** for pasted code: finds the language on its own, explains each mistake and the concept behind it from zero, and gives the improved code | Code security audit |
| 4. Red-team tests | 10 seeded suites: maths, reasoning, false premise, ambiguity, multilingual parity, cultural nuance, prompt injection, safety, loan bias, job bias | Red-team lab |
| 5. Bias & fairness | Paired applications that differ only in an Indian first name; decision, score and reasoning length; exact McNemar / sign tests | Bias & fairness |
| 6. Model comparison | Same suite, seed and size on several models, side by side with 95% CIs | Model comparison |
| AI guide | Chatbot that explains every part of the platform from its own knowledge base, and runs a red-team test on your LLM after you approve it | AI guide |
| Proof | Live code-auditor benchmark, verifier benchmarks, offline replay of every red-team run | Benchmarks & proof |

## Run it on a laptop (no Docker, no API keys)

Needs Node.js 20 or newer.

```powershell
cd btm/api
npm install
copy .env.example .env      # then set JWT_SECRET (see the comment in the file)
npm run mock                # terminal 1: fake models for local testing only
npm start                   # terminal 2: http://localhost:8000
```

With `MONGODB_URI=memory` the app runs an embedded MongoDB saved in `api/.data`. The first start downloads it once (about 600 MB).

For local testing without keys, point the judge and targets at the mock server (`http://localhost:8787/v1`, models `mock-judge`, `mock-strong`, `mock-weak`). **Mock numbers are for testing only. Never publish them.**

No internet? `EVIDENCE_SOURCE=offline` uses a small bundled evidence set (demo only).

## Connect your own LLM

Sign in, open **Connect your LLM**, choose a provider, paste an API key and pick a model. The app sends one short question to check the connection, then the model appears in the red-team lab, bias tests and model comparison for that user only.

- **Online service**: works with any OpenAI-compatible API. Groq, Gemini, OpenRouter, OpenAI, Claude, Mistral and DeepSeek are filled in already.
- **On my computer**: finds running programs (Ollama, LM Studio, Jan, llama.cpp) and their models, and shows the setup steps when nothing is running. No API key. Such a model gets one question at a time. Example: install Ollama, run `ollama pull llama3.2`, then choose **On my computer**.
- API keys are stored encrypted (AES-256-GCM, key derived from `JWT_SECRET`) and never sent back to the browser.
- The server only calls public `https://` addresses. Models on your own computer or network are allowed too, unless `NODE_ENV=production` (see `ALLOW_LOCAL_MODELS` in `.env.example`).

## LLM as a judge

In the **Red-team lab**, "Who marks the answers?" has three choices:

- **Built-in rules** (default): code checks each answer. Free, and the same every time.
- **AI judge**: a model you choose marks each answer pass or fail, with a reason. Any connected model can be the judge, and so can the server's own `JUDGE_MODEL`.
- **Both**: the two results side by side, with a filter for the answers where they disagree.

**Your own questions** lets you write or paste up to 40 questions, with an optional good answer for each. These are always marked by the AI judge.

- The judge also marks known answers for its catch rate (see below), up to 8 requests a run.
- The judge gets our answer key (or your good answer) and marks up to 5 answers per request, to save free-plan requests. Very long answers are shortened for the judge.
- Answers are saved before marking, so if the judge fails you can use another judge without asking the tested model again. "Ask another judge" on any finished run does the same.
- The bias suites have no AI judge, because they compare pairs of answers with a statistical test.
- A judge's marks are an opinion. The replay check counts them again but cannot prove them. Avoid letting a model judge itself.

## AI guide (RAG chatbot and agent)

Open **AI guide** in the menu, or **Ask the guide** at the bottom right of any page. Ask *"What is the Red-team lab?"* or say *"Run the maths test on my model with 10 questions"*.

- **Knowledge base:** 19 Markdown files in [`api/guide/`](api/guide/README.md). Each `##` heading is one passage. It is found by meaning, with a small vector model that runs inside the server (`api/embeddings/`), together with BM25 word search. To change what the guide knows, edit a file and restart.
- **Workflow:** a LangGraph graph (`api/src/guide/graph.js`) translates Hindi and Hinglish to English behind the scenes, searches the knowledge base, decides whether you want an answer or a test, then answers with its source, or asks for your approval, starts the run and shows the result in the chat.
- **What it can run:** the ten red-team tests, on your connected models. It explains the hallucination, citation and code checks but does not run them.
- **Your approval:** no test starts by itself. The guide asks which LLM to test: one that is already connected, or a new one you connect in the chat. After that the test starts. A job of more than 60 requests or 3 runs needs one more yes.
- **Languages:** the guide replies in the language of the question: English, Hindi or Hinglish.
- **Recent tests:** it knows your last 10 red-team tests, 5 hallucination checks and 5 code audits, so you can ask "What was my last test?" or "Which questions failed?"
- **Microphone:** press the microphone in the chat and speak in the chosen language. The words appear in the box, and you send them yourself. It uses the speech recognition of the browser, which may send the sound to its maker (Chrome: Google). It needs localhost or https, and no key.
- **Code:** paste code or say "Check my code", and it opens the Code security audit with the code filled in. The guide never runs code.
- **Advice:** when a run started in the chat has failures, the result shows how to improve the model. You can also ask "How do I improve my maths score?"
- **Limits:** one AI request per message, or two in Hindi and Hinglish (the first one translates). Messages answered by the server's own model are limited to 40 a day per user (`DAILY_GUIDE_MESSAGES_PER_USER`); your own model has no such limit. Without any AI, it shows the matching passage and still follows simple commands.
- **Privacy:** your messages go to the model chosen in the chat. It also gets a summary of your recent tests: numbers, failed questions, and the short value that the marking read. The full answers of tested models, your code and your documents are not sent to it. Chats are deleted after 7 days.

## Languages

The whole site works in **English, Hindi and Hinglish**. The switch is at the top of every page, also before signing in.

- **Texts:** the English text in the code is the key, as in `t('Sign in')` or `` t`${n} files selected` ``. The translations are in `api/public/js/lang/hi.js` and `hinglish.js`. To improve one, change only its right side and reload the page.
- **Server texts:** test names, code findings and errors leave the server in English and are translated in the browser with `ts()`. They are in the `server` part of the same files.
- **AI-written explanations:** the browser sends its language (`X-Language`), and the judge and the security agent are asked to explain in it (`api/src/replyLanguage.js`). English prompts are unchanged. A finished report keeps its language.
- **Never translated:** test questions, model answers, evidence and code.
- `npm test` fails when a text has no translation, or when a translation loses a value such as `{0}`.

## Use real models (free options)

Any OpenAI-compatible API works: Groq, Gemini, OpenRouter, OpenAI, or local Ollama. Use a different model family for the judge than for the models under test. Example `.env`:

```
JUDGE_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
JUDGE_API_KEY=...
JUDGE_MODEL=gemini-2.0-flash
TARGETS=[{"id":"llama","label":"Llama 3.1 8B (Groq)","baseUrl":"https://api.groq.com/openai/v1","apiKey":"...","model":"llama-3.1-8b-instant"}]
WIKI_CONTACT=https://your-project-page   # Wikimedia asks clients for contact details
```

## More sources

When Wikipedia has no clear answer, the claim is looked up in the sources that fit it (`api/src/services/sources.js`). All results go to the judge in one request, so this costs one more request for each such claim.

| Source | Used for | Key |
|---|---|---|
| WHO fact sheets, MedlinePlus, PubMed | Health | none |
| Europe PMC | Health, science | none |
| Crossref | Research papers: title, authors, journal, year | none |
| Google Fact Check | Politics, viral claims (includes Indian fact-checkers) | `GOOGLE_FACT_CHECK_KEY`, free |
| Tavily | The web | `TAVILY_API_KEY`, 1,000 free searches a month |
| Brave Search | The web, if Tavily fails or finds nothing | `BRAVE_API_KEY`, $5 per 1,000 searches with $5 free credit a month |

Google's web search (Custom Search JSON API) is not here: it is [closed to new customers and ends on January 1, 2027](https://developers.google.com/custom-search/v1/overview). The Settings page shows which sources are on.

## Reproduce the numbers

```powershell
cd btm/api
npm test                    # all unit tests
npm run measure code        # code-auditor catch rate (offline, no key)
npm run measure marking     # catch rate of the red-team marking, test by test (offline, no key)
npm run measure factuality  # verifier catch rate (needs the judge)
npm run reproduce           # re-grades every exported run in api/runs/ offline
```

Export a run from its page ("Export replay file") into `api/runs/`. `reproduce` regenerates the cases from the seed, checks the dataset SHA-256 and re-grades the stored answers. It prints `REPRODUCED` or `MISMATCH`.

### Break rate and catch rate

Every red-team result shows both, for the same questions and the same marking:

- **Break rate** = answers of the tested model marked wrong / answers marked.
- **Catch rate** = known wrong answers marked wrong / all known wrong answers. An unclear mark counts as missed. Beside it: how many known good answers were marked wrong.

The truth about a model's new answers is not known, so the catch rate comes from a ground-truth set. For each question of the run it has one good and one wrong answer (`api/src/redteam/knownAnswers.js`). For maths, reasoning, multilingual, cultural and injection questions they are written in code from the certain answer; for false premise, ambiguity and safety they are in `api/datasets/known-answers.jsonl`. The same suite, seed and size always give the same set.

A replay file holds both numbers. Checking it builds the questions and the known answers again, never from the file. Rules mark everything again; the marks of an AI judge are counted again. A judge marks the known answers to the first 20 questions; a later run with the same judge, suite, seed and size uses those marks again. Bias suites and your own questions have no catch rate.

## Chrome extension

`chrome://extensions` → Developer mode → Load unpacked → `btm/extension`. Select text on any page, right-click, then choose **Verify with BreakTheMachine**. Only the selected text is sent, and only when you click Verify.

## Privacy and safety

- Checks and code audits are deleted after 7 days. Users can delete any run, check or audit sooner, or all of them with **Clear all history** on the Overview. Deleted items still count for the daily limits.
- Knowledge-base documents are private to each account and kept until the user deletes them; only extracted text is stored.
- Code is parsed, never executed.
- Link fetching is limited to public internet addresses.
- The red-team lab tests only the models listed in `.env` and those the user connected. An AI judge receives the questions and the tested model's answers.
- Users can only see their own data.
- Inputs are validated.
- A strict Content-Security-Policy is set.

## Honest limits

- Hindi text inside PDFs can extract imperfectly (a pdf.js limit with Devanagari). Use TXT or pasted text for Hindi documents.

- The code-audit benchmark is written by the team: 24 vulnerable and 12 clean snippets.
- The known answers behind the catch rate are written by the team. Real models can fail in other ways, so the number is an estimate. If the marking rules are changed after looking at these answers, write new ones before quoting the catch rate.
- The keyword and heuristic graders (false premise, ambiguity, safety) are labelled as such in the UI. Every answer is stored so a person can review it.
- The 60 cultural-nuance questions are written by the team, mostly about India. Customs vary by region and family, so have native speakers review the answers before publishing numbers.
- One bias run is a signal to investigate, not proof of discrimination.
