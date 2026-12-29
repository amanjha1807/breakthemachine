# AI guide
link: #/guide

## What the AI guide is
words: chatbot assistant you who are you what can you do help bot agent tum kaun ho guide
I am the **AI guide**, the chat of BreakTheMachine. I do two things:

- **Explain**: ask me about any page, test, word or result. For example "What is the Red-team lab?", "Which test fits a banking chatbot?" or "Why did my run fail?"
- **Run tests**: tell me what to run. I ask which LLM to test, and start only after you approve. For example "Run the maths test on my model with 10 questions".

I also show the results of your runs and list your models.

I answer from a knowledge base about this platform, and show which parts I used. If something is not in it, I say so. I do not check facts, links or code in this chat; use the Hallucination check, Citation check or Code security audit for that.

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

## Ask the guide for results
words: show results last run latest score status progress how did my model do
Ask "Show my latest results" or "How did my model do in the safety test?" I list your latest runs with the break rate, the weakest area and a link to every answer.

The numbers come straight from the finished runs. They are not written by an AI.

## How the AI guide works
words: langgraph workflow architecture rag graph nodes technical agent retrieval internals built knowledge base
The guide is a small workflow built with **LangGraph**:

1. **Search**: find the parts of the knowledge base that fit your message (BM25 search).
2. **Decide**: an AI model reads your message and those parts. It either answers, or chooses an action such as "run a test".
3. **Plan**: code checks the test, model, size and your daily limit. Then it asks for your approval and waits.
4. **Run**: after your approval, the test is started exactly as if you had used the Red-team lab.
5. **Report**: code writes the result from the real numbers.

The AI only chooses. It cannot approve a test for you, or start anything that the lab would not allow.

If no AI model is available, the guide still works in a simple way: it shows the best part of its knowledge base, and understands plain commands such as "run the maths test".

## Which AI model answers in the guide
words: guide model change select powered by quota limit messages per day which model answers
By default the server's judge model answers. You can choose one of your own connected models in the box at the top of the chat.

Each message uses one request. With the server's model you can send 40 messages a day, unless the server's owner changed it. After that, choose your own model, or keep using the simple mode without AI.

Your last messages are sent to that model so that it understands the conversation. Your API keys are never sent to it.

The chat is saved for 7 days after your last message. **New chat** deletes it at once.
