# AI guide
link: #/guide

## What the AI guide is
words: chatbot assistant you who are you what can you do help bot agent tum kaun ho guide
I am the **AI guide**, the chat of BreakTheMachine. I do two things:

- **Explain**: ask me about any page, test, word or result. For example "What is the Red-team lab?", "Which test fits a banking chatbot?" or "Why did my run fail?"
- **Know your tests**: ask about your recent tests, checks and code audits. For example "What was my last test?" or "Which questions did my model fail?"
- **Run tests**: tell me what to run. I ask which LLM to test, and start only after you approve. For example "Run the maths test on my model with 10 questions".

I also show the results of your runs and list your models.

I answer from a knowledge base about this platform, and show which parts I used. If something is not in it, I say so. I do not check facts, links or code in this chat; use the Hallucination check, Citation check or Code security audit for that. Paste code here or ask me to check it, and I take you to the Code security audit.

## Tell the guide to run a test
words: agent command instruction run start automatic agentic example commands launch natural language order
Say which test to run. You can add the model, the number of questions, the seed and who marks the answers:

- "Run the maths test"
- "Run the safety test on Llama with 20 questions"
- "Run prompt injection and reasoning on all my models"
- "Run every test with 5 questions"
- "Run the false premise test and let an AI judge mark it too"
- "Mere model par reasoning test chalao"

If you leave something out, I use 10 questions, seed 42 and the built-in rules.

**I never start a test without your approval.** I ask which LLM to test: one that is already connected, or a new one that you connect in the chat. The result appears in the chat when the run is finished.

I cannot start "Your own questions", because you have to write them in the Red-team lab.

## Approval before a test starts
words: approve permission confirm human in the loop ask before which llm choose already connected connect new in chat automatically start without asking cancel
Every test you ask for in this chat waits for you first:

- **You named no LLM and have several**: I list the connected ones. Choosing one is your approval, and the test starts.
- **You named one, or have only one**: I say which test, which LLM and about how many requests, and ask "Shall I start?"
- **You want another one**: choose **Connect a new LLM**. A form opens in the chat. When your LLM answers, the test starts on it.
- **A big job**, more than 60 requests or more than 3 runs: I always ask "Shall I start?", also after you chose the LLM.

Example: you say "Run the maths test". I ask which LLM. You choose Connect a new LLM, pick Groq, paste the key and choose a model. The maths test then starts on it.

Say "Cancel" to stop. You can ask me something else in between; the test keeps waiting. Type your API key only into the form, never as a chat message.

## Use the guide in Hindi or Hinglish
words: language multilingual hindi hinglish english bhasha translate change language choose bolna likhna hindi mein jawab भाषा हिंदी
I reply in the language of your question: English, Hindi or Hinglish. You do not have to choose anything, and you can switch at any time.

The language of the whole site is changed at the top of the page, and this chat starts in it. The choice next to the message box follows your last message. It sets the texts around the chat, and it decides when a message does not show a language, such as "ok" or the name of a model.

Examples:

- "Red-team lab kya hai?"
- "Maths टेस्ट 10 सवालों के साथ चलाओ"
- "Mere model par safety test chalao"

Names of tests, pages and models stay in English, so you can find them on the website. The sources I show are in English too. The switch at the top of the page changes the language of the whole website.

Without an AI model, I cannot translate. Then use English, or tap the suggested replies.

## Speak to the guide with the microphone
words: mic microphone voice speech speak talk dictate audio input bolkar aawaz bolna mic se type without typing
You can speak instead of typing:

1. Choose the language of the chat next to the message box: English, Hindi or Hinglish. Speak in that language.
2. Press the **microphone** button. The first time, the browser asks if it may use the microphone. Allow it.
3. Speak. Your words appear in the box. I stop listening after a short pause, or when you press the button again.
4. Correct the text if needed, then press **Send**. Nothing is sent by itself.

Example: choose Hinglish and say "Mera last test kaisa tha?"

With Hinglish, your words are written in Roman letters, and a few spellings can look odd.

Your browser turns the speech into text. Many browsers send the sound to their own speech service for that, for example Chrome to Google. BreakTheMachine never gets or keeps the sound, only the text that you send. It needs no API key.

If it does not work: allow the microphone with the icon next to the web address, check your internet, or try Chrome or Edge. The website must be opened on localhost or with https.

## Ask the guide for results
words: show results last run latest score status progress how did my model do feedback
Ask "Show my latest results" or "How did my model do in the safety test?" I list your latest runs with the break rate, the weakest area and a link to every answer. If something failed, I also show how to improve it.

You can also ask "My LLM got a low score in maths, how do I improve it?" I look at your latest results and suggest steps.

The numbers come straight from the finished runs. They are not written by an AI.

## Ask about your recent tests
words: recent tests history last test previous yesterday which questions failed compare did my model get better my tests pichhla test mera last test audit check
I can see what you did on the website lately: your last 10 red-team tests and your last 5 hallucination checks and code audits. Ask for example:

- "What was my last test and how did it go?"
- "Which questions did my model fail in the maths test?"
- "Did my model get better since the last run?"
- "What did my last code audit find?"

I see the numbers, the questions that failed, and the short answer that our marking read. I do not see the full answers of your model, your pasted code or your documents. To read a full answer, open the run.

A Citation check is not saved, so I cannot see it later. I only see your own tests, never those of other people.

## Run or check code from the chat
words: run my code execute code check code paste code program script chat code auditor chala do mera code debug fix explain code
Paste your code in the chat, or say "Check my code". I take you straight to the **Code security audit**, with your code already filled in. Press the start button there.

It shows what is wrong, explains why, and gives you better code. Neither I nor the audit runs your code: it is only read. Nothing starts until you press the button.

Pasted code is not sent to the AI model of this chat.

## How the AI guide works
words: langgraph workflow architecture rag graph nodes technical agent retrieval internals built knowledge base vector embedding semantic search bm25
The guide is a small workflow built with **LangGraph**:

1. **Translate**: a message in Hindi or Hinglish is turned into English by the AI model, behind the scenes.
2. **Search**: the English text becomes a vector, and the parts of the knowledge base with the closest meaning are found. A word search (BM25) helps with exact names.
3. **Decide**: an AI model reads your message and those parts. It either answers, or chooses an action such as "run a test".
4. **Plan**: code checks the test, model, size and your daily limit. Then it asks for your approval and waits.
5. **Run**: after your approval, the test is started exactly as if you had used the Red-team lab.
6. **Report**: code writes the result from the real numbers.

The AI only chooses. It cannot approve a test for you, or start anything that the lab would not allow.

If no AI model is available, the guide still works in a simple way: it shows the best part of its knowledge base, and understands plain commands such as "run the maths test".

## Which AI model answers in the guide
words: guide model change select powered by quota limit messages per day which model answers
By default the server's judge model answers. You can choose one of your own connected models in the box at the top of the chat.

Each message in English uses one request. A message in Hindi or Hinglish uses two, because it is translated first; suggested replies and a simple yes or no are not. With the server's model you can send 40 messages a day, unless the server's owner changed it. After that, choose your own model, or keep using the simple mode without AI.

Your last messages are sent to that model so that it understands the conversation. Your API keys are never sent to it.

The chat is saved for 7 days after your last message. **New chat** deletes it at once.
