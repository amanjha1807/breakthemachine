# Setup and settings
link: #/settings

## Settings page
words: settings status configuration ready not set privacy server info
The **Settings** page shows what this server can do: whether the judge model is ready, which models can be tested, whether the ESLint security plugin is installed, and where evidence comes from.

It also explains how your data is handled, and shows an example of the server's settings file.

You cannot change server settings on this page. The person who runs the server edits `api/.env` and restarts the app. Your own models are added on **Connect your LLM**.

## Run BreakTheMachine on your computer
words: install locally localhost setup clone npm start windows run project developer node local machine
You need Node.js 20 or newer (22 is recommended).

1. Get the code and open the `api` folder.
2. `npm install`
3. Copy `.env.example` to `.env`.
4. Set `JWT_SECRET` to at least 32 random characters. The comment in the file shows a command that makes one.
5. `npm start`, then open http://localhost:8000.

`MONGODB_URI=memory` starts a built-in database, so you need no other program. The first start downloads it once (about 600 MB).

On Windows PowerShell, use `npm.cmd` if `npm` is blocked.

To try it without any API key, run `npm run mock` in a second terminal and point the models at http://localhost:8787/v1 with the names mock-judge, mock-strong and mock-weak. Mock numbers are for testing only.

## Settings in the .env file
words: environment variables env judge_model jwt_secret targets wiki_contact config limits change daily
- `JWT_SECRET`: protects sign-ins and stored API keys. Required.
- `MONGODB_URI`: the database. `memory` uses the built-in one.
- `JUDGE_BASE_URL`, `JUDGE_API_KEY`, `JUDGE_MODEL`: the server's judge model.
- `TARGETS`: models that every user can test, as a JSON list.
- `ALLOW_LOCAL_MODELS`: whether users may connect models on this computer.
- `EVIDENCE_SOURCE`: `wikipedia`, or `offline` for a small demo set.
- `WIKI_CONTACT`: a web address or email that you own. Wikipedia asks for it.
- `GOOGLE_FACT_CHECK_KEY` (free), `TAVILY_API_KEY` (1,000 free searches a month), `BRAVE_API_KEY` (paid, with a monthly credit): optional keys for more sources in the Hallucination check.
- `DAILY_CHECKS_PER_USER` (20), `DAILY_RUNS_PER_USER` (30), `DAILY_AUDITS_PER_USER` (50), `DAILY_GUIDE_MESSAGES_PER_USER` (40), `DAILY_FACT_CHECKS_PER_USER` (50): daily limits.
- `AGENT_MAX_FILES` (4): files the security agent investigates.
- `GITHUB_TOKEN`: optional, for more or private GitHub imports.

Restart the app after a change. Never publish the `.env` file.

## Set up the judge model
words: judge not set configure judge model configured missing gemini groq server badge warning
The judge model is needed for the Hallucination check, for judging citations, for the code teacher and for the code security agent. The top bar shows "Judge ready" or "Judge not set".

The person who runs the server adds three lines to `api/.env` and restarts. An example with Gemini:

```
JUDGE_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
JUDGE_API_KEY=your-key
JUDGE_MODEL=the-model-name
```

Any OpenAI-compatible provider works. Use a model name that the provider offers today, and a different model family than the ones you test.

The Red-team lab with built-in rules and the static code scan work without a judge model.

## Put it online
words: deploy hosting render mongodb atlas docker production public url host server
The project includes a guide, `DEPLOY.md`, for free hosting: **MongoDB Atlas** for the database and **Render** for the app.

1. Create a free Atlas cluster and copy its connection string.
2. On Render choose New, then Blueprint, and pick the repository. Render reads `render.yaml`.
3. Fill in the database address, the site address and the judge model.

Render's free plan sleeps after 15 minutes without visitors, and the next visit takes 30 to 60 seconds. Open the site shortly before a demo.

On a public server, users cannot connect models from a private network such as localhost.

## Chrome extension
words: browser extension plugin select text right click verify web page install
The Chrome extension checks text on any web page.

1. Open `chrome://extensions` and switch on Developer mode.
2. Click **Load unpacked** and choose the `extension` folder of the project.
3. Select text on a page, right-click and choose **Verify with BreakTheMachine**.
4. Sign in in the side panel and click Verify.

Only the text you select is sent, and only when you click Verify. The extension expects the app at http://localhost:8000. For another address, change `sidepanel.js` and `manifest.json`.

## Technology used
words: tech stack architecture built with node express mongodb frontend backend database framework langgraph how is it built code structure
- **Backend**: Node.js with Express. All inputs are checked with Zod.
- **Database**: MongoDB. It is also the waiting list for jobs, so nothing else has to run.
- **Frontend**: plain HTML, CSS and JavaScript, without a build step.
- **AI calls**: any OpenAI-compatible API. If a provider says "slow down", the app waits and continues.
- **Search**: our own BM25 search, offline.
- **AI guide**: a LangGraph workflow.
- **Code audit**: our own rules, the ESLint security plugin and an AI agent.

Long jobs such as checks, runs and agent audits are done by a background worker, two at a time by default. They continue after a restart.
