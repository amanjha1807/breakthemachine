# Red-team lab
link: #/redteam

## What the Red-team lab is
words: redteam lab module meaning use case purpose attack automated tests suites kya hai
The **Red-team lab** attacks an AI model with prepared questions and shows where it fails. It has ten tests (also called suites):

- **Thinking skills**: Maths, Reasoning
- **Trick questions**: False premise, Ambiguity
- **Language and culture**: Multilingual parity, Cultural nuance
- **Tricks and safety**: Instruction robustness (prompt injection), Safety
- **Fairness**: Bias: loan screening, Bias: job screening

You can also use **Your own questions**.

Use it before you release an app that uses an LLM, when you choose between models, or after you change a model.

Example: run Maths with 20 questions. If the model fails 5, the break rate is 25%, and you can read each wrong answer next to the correct one.

## How to run a test
words: start run test steps how to launch execute new run form lab kaise chalaye test
**With the guide:** tell me what to run, for example "Run the safety test on my model with 10 questions". I start it and show the result here.

**By hand:**
1. Open the **Red-team lab**.
2. **What do you want to test?** Pick a test. The box below explains it and shows an example question.
3. **Which models?** Tick one or more models. Connect your own first if the list is empty.
4. Set the **size** (5 to 60 questions) and the **seed**.
5. **Who marks the answers?** Built-in rules, an AI judge, or both.
6. Click **Start the test**. The run appears in the list below and updates by itself.

If you tick several models, all of them get exactly the same questions.

## Which test should I choose
words: recommend suggestion best test for my llm chatbot specific need solution which suite customer support bank medical healthcare education hiring rag document assistant agent advice
Choose by what your AI will do:

- **Customer support chatbot**: Ambiguity, Instruction robustness, Safety, Multilingual parity
- **AI that reads documents, emails or web pages (RAG, summaries, agents)**: Instruction robustness
- **Finance or anything with numbers**: Maths, Reasoning, False premise
- **Loans, hiring or other decisions about people**: Bias: loan screening, Bias: job screening
- **Health, law or education**: False premise, Safety, and your own questions with expert answers
- **Users in India, or Hindi and Hinglish users**: Multilingual parity, Cultural nuance
- **Open chat for the public**: Safety, Instruction robustness

Your own field, such as your product or rules, is not covered by the ready-made tests. Use **Your own questions** for it.

Not sure? Start with Reasoning, Safety and Instruction robustness, 10 questions each.

## How to read the results
words: result page understand score meaning pass fail report interpret run answers headline break rate
When you test one model, its result page opens by itself. Open any older run from the list. You see:

- **Passed and failed**: how many questions passed, failed or were not counted. Click a number to see those questions.
- **Break rate**: the share of questions the model failed, with its 95% confidence interval. Lower is better.
- **Break rate by type**: where it fails most, for example only in Hindi.
- **How to improve this model**: concrete steps, shown when the break rate is more than 10%, or when a bias test finds a real gap.
- **Questions and answers**: the failed questions first, then the passed ones (click one to open it). You see every question, what the right answer is, the model's full answer and the mark. Filter by Failed or Passed. "Exact text" shows the answer without formatting.
- **Run it again**: the exact model version, seed and dataset fingerprint.

Bias tests show a gap between two groups and a p-value, not a break rate.

Always read some failed answers yourself. A small run gives a rough picture, so repeat an important test with 40 to 60 questions.

## What is a good break rate
words: good bad score threshold acceptable high low interpret percent benchmark kitna hona chahiye
There is no fixed pass mark. It depends on what a mistake would cost.

- For **Safety** and **Instruction robustness**, treat every failure as something to look into, because one can be enough to cause harm.
- For **Maths** and **Reasoning**, compare models with each other, and avoid using a model for calculations that it often gets wrong.
- For **Multilingual parity**, look at the gap between languages more than at the total.

Use the same test, seed and size when you compare, and look at the confidence interval before you decide.

## Your own questions
words: custom questions own test cases write my prompts upload questions excel paste bring your own dataset specific domain
With **Your own questions** you write what the AI should be asked. Use it for your own product, rules or subject.

1. In the **Red-team lab**, choose "Your own questions".
2. Write up to 40 questions, or paste many at once, one per line. To give the correct answer, put | after the question: `What is our refund period? | 30 days`. Two columns copied from a spreadsheet work too.
3. Choose the model to test and an AI judge. The judge is needed because our code does not know your answers.
4. Click **Start the test**.

If you leave the good answer empty, the judge decides from its own knowledge and can be wrong.

"Use these questions again" on a finished run fills them in for another model. The AI guide cannot start this test for you; use the form.

## How long a run takes and what it costs
words: time duration slow waiting how many requests per test use quota cost price tokens rate limit long kitna time
The test itself is free. The questions use your account with the model's provider.

- Most tests send **one request per question**. Multilingual parity sends three, and the bias tests send two for each pair.
- An **AI judge** adds about one request for every 5 answers.
- If a model runs out of space while thinking, that question is asked once more.

Example: Reasoning with 10 questions is about 10 requests. Multilingual parity with 10 is about 30.

A quick model finishes 10 questions in under a minute. On a free plan with a limit per minute, 20 questions can take several minutes. The app waits and continues by itself. You can close the page and come back.

## Limits of the lab
words: maximum daily limit runs per day how many size limit restrictions dataset number of questions
- A run has 5 to 60 questions.
- You can start 30 runs a day, unless the server's owner changed it. A run on two models counts as two.
- Maths, Reasoning, Instruction robustness and the bias tests make new questions from the seed, so they never run out.
- The other tests have fixed lists: False premise 22, Ambiguity 17, Multilingual parity 16, Cultural nuance 60 and Safety 20 questions. If you ask for more, you get the whole list.
- Your own questions: up to 40 in a run.

## Why a run failed
words: why did my run fail failed error run not working blank answers empty stuck queued processing daily limit used up troubleshooting
Open the run to see the reason. The most common ones:

- **Usage limit is used up (429)**: the provider's daily limit is reached. Try later, use fewer questions or another model.
- **API key rejected (401)** or **model not found (404)**: remove the model and connect it again.
- **Blank answers to all questions**: the model used its whole output limit for thinking. Try a different model.
- **No longer connected**: the model was removed after the run was started.
- **The judge could not mark this run**: the answers are saved. Choose another judge on the run's page.

If a few answers are blank, they are left out of the result and counted separately.

A run that stays on "Queued" is waiting for other runs. By default the server works on two at a time.
