# About BreakTheMachine
link: #/

## What BreakTheMachine is
words: platform website app tool about overview introduction kya hai kis liye purpose product this site yeh platform btm
BreakTheMachine is a website that tests AI. Its motto is "Don't trust AI. Test it."

AI models sound sure of themselves even when they are wrong. BreakTheMachine helps you find out where an AI goes wrong before your users do. It does two jobs:

- **Verify what an AI has written.** It checks the facts in an AI answer, the links an AI cites, and the code an AI writes.
- **Attack an AI model.** It sends a model prepared sets of difficult questions and measures how often the model fails. This is called red teaming.

Every result comes with proof: the source that was used, the full question and answer, a 95% confidence interval, or a replay file that anyone can check again.

## Everything you can do here
words: website features list modules components pages menu all tools what can i do capabilities parts sections kya kya kar sakte
- **Hallucination check**: paste an AI answer and see which facts are supported, contradicted or could not be verified.
- **Knowledge base**: upload your own documents, so facts can be checked against them.
- **Citation check**: see whether a cited link is real and supports the sentence.
- **Code security audit**: find security problems in code, with an AI agent that proposes fixes.
- **Connect your LLM**: add your own AI model so you can test it.
- **Red-team lab**: run ten ready-made tests, or your own questions, on a model.
- **Bias & fairness**: see whether a model treats people differently because of their name.
- **Model comparison**: put several models side by side on the same test.
- **Proof** (benchmarks): see how accurate our own checkers are, and verify replay files.
- **AI guide**: this chat. It explains the platform and starts tests for you.
- **Settings** (the gear at the bottom of the menu): see what this server is set up to do.

There is also a Chrome extension for checking text on any web page.

## Who it is for
words: audience users developer student company team kiske liye target users use case who should use
- **Developers building with an LLM**: connect the model, run the tests, and see where it breaks before release. Audit AI-written code.
- **AI teams choosing a model**: compare several models on exactly the same questions.
- **Students and citizens**: check whether an AI answer is true, in English, Hindi or Hinglish.
- **Companies**: check AI answers against their own policies and documents, and test for bias in decisions about loans or jobs.

Example: a team wants a support chatbot that answers in Hindi. They connect two models, run Multilingual parity, Cultural nuance and Instruction robustness on both, and pick the one that breaks less.

## Where to start
words: getting started first step begin new user beginner tutorial onboarding kaise shuru how to use platform quick start walkthrough
If you want to **test an AI model**:
1. Open **Connect your LLM**, choose the provider, paste the API key and pick the model.
2. Ask me "Run the maths test on my model", or open the **Red-team lab** and start a test yourself.
3. Open the finished run to read every question, the full answer and the marks.
4. Repeat with other tests, then use **Model comparison** to compare with another model.

If you want to **check something an AI wrote**: open **Hallucination check** for facts, **Citation check** for a link, or **Code security audit** for code.

New to red teaming? Start with Reasoning or Maths, with 10 questions. They are quick and easy to understand.

## Account and sign in
words: login register signup password account create email logout session expired sign out free cost price
You need a free account. Click **Get started**, then enter an email address and a password of at least 10 characters.

You are signed out after one hour, or when you close the browser tab. Sign in again to continue. Your results are kept.

Each account sees only its own checks, documents, connected models and runs.

There is no "forgot password" page at the moment, so keep your password safe.

The platform itself is free. If you connect a model, its provider may charge you or limit how many requests you can make.

## Overview page
words: dashboard home main page summary tiles
The Overview is the first page after you sign in. It shows:

- four numbers: AI answers checked, wrong claims, serious (critical or high) code issues, and tests run
- how your models are doing, with the break rate and the weakest test of each. Click one to open the Model dashboard
- your recent activity: checks, audits and tests in one list
- a short menu that leads to each tool

If the server has no judge model, or there is no model to test, a warning at the top says what is missing.

## Languages supported
words: hindi hinglish english bhasha language translate multilingual support indian languages site change switch menu buttons भाषा हिंदी
The whole site works in **English, Hindi and Hinglish**. Click the language you want at the top of any page: **English**, **हिंदी** or **Hinglish**. All menus, buttons, help texts, reports and error messages change at once, and your choice is remembered in this browser.

- **Reports**: an explanation that an AI writes, for example why a claim is wrong, is written in the language the site had when you started the check, audit or run. Explanations of code are the exception: on the Hindi site they are in Hinglish. Older reports keep theirs.
- **Checking facts**: the text can be English, Hindi or Hinglish. Evidence comes from English or Hindi Wikipedia, your own documents, or other sources, which are mostly in English.
- **Testing models**: the tests use English, Hindi and Hinglish questions. The questions and the model's answers are never translated, because they are the evidence.
- **AI guide**: it replies in the language of your question.

After a change of language the page loads again. The text you typed is kept, but a chosen file, a password or an API key has to be entered again.

## Hackathon background
words: ghci problem statement theme human centered ai challenge break the machine
BreakTheMachine was built for the GHCI '27 hackathon. It answers Problem Statement 3, "Break the Machine", under the theme "Human-Centered AI: Solving for Scale, Solving for All".

It covers the whole question of trusting AI: checking what an AI says (facts and citations), checking what it writes (code), and finding where models break (reasoning, language, culture, safety, prompt injection and bias).
