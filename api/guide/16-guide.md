# AI guide
link: #/guide

## What the AI guide is
words: chatbot assistant you who are you what can you do help bot agent tum kaun ho guide
I am the **AI guide**, the chat of BreakTheMachine. I do two things:

- **Explain**: ask me about any page, test, word or result. For example "What is the Red-team lab?", "Which test fits a banking chatbot?" or "Why did my run fail?"
- **Run tests**: tell me what to run and I start it on your connected model. For example "Run the maths test on my model with 10 questions".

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

If you leave something out, I use 10 questions, seed 42 and the built-in rules. If you have several models and name none, I ask which one.

Before a big job, more than 60 requests or more than 3 runs, I ask you to confirm. The result appears in the chat when the run is finished.

I cannot start "Your own questions", because you have to write them in the Red-team lab.

## Ask the guide for results
words: show results last run latest score status progress how did my model do
Ask "Show my latest results" or "How did my model do in the safety test?" I list your latest runs with the break rate, the weakest area and a link to every answer.

The numbers come straight from the finished runs. They are not written by an AI.

## How the AI guide works
words: langgraph workflow architecture rag graph nodes technical agent retrieval internals built knowledge base
The guide is a small workflow built with **LangGraph**:

1. **Search**: find the parts of the knowledge base that fit your message (BM25 search).
2. **Decide**: an AI model reads your message and those parts. It either answers, or chooses an action such as "run a test".
3. **Plan**: code checks the test, model, size and your daily limit. It asks you if something is missing or if the job is big.
4. **Run**: the test is started exactly as if you had used the Red-team lab.
5. **Report**: code writes the result from the real numbers.

The AI only chooses. It cannot start anything that the lab would not allow.

If no AI model is available, the guide still works in a simple way: it shows the best part of its knowledge base, and understands plain commands such as "run the maths test".

## Which AI model answers in the guide
words: guide model change select powered by quota limit messages per day which model answers
By default the server's judge model answers. You can choose one of your own connected models in the box at the top of the chat.

Each message uses one request. With the server's model you can send 40 messages a day, unless the server's owner changed it. After that, choose your own model, or keep using the simple mode without AI.

Your last messages are sent to that model so that it understands the conversation. Your API keys are never sent to it.

The chat is saved for 7 days after your last message. **New chat** deletes it at once.
