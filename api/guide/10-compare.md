# Model comparison
link: #/compare

## What Model comparison is
words: compare models side by side which model is better best llm tulna choose use case
**Model comparison** shows how several models did on the same test, side by side.

Every model gets exactly the same questions (same test, seed and size), so a difference comes from the model and not from the questions.

Use it to choose a model, to see if a cheaper model is good enough, or to check that a new version is not worse.

Example: Reasoning, seed 42, 20 questions. Model A breaks on 10% and model B on 35%. Their confidence intervals also matter: if they overlap, run more questions before you decide.

## How to compare models
words: steps compare two models run on all how to comparison kaise compare
1. Connect at least two models on **Connect your LLM**.
2. Open **Model comparison** and choose the test, seed and size.
3. Click **Run on all models**.
4. When the runs finish, the table shows each model's break rate, confidence interval and the result by type. Click a row to read the answers.

Or ask me: "Run the reasoning test on all my models."

Runs with a different seed, size or judge are shown in separate tables, because comparing them would not be fair. Your own questions cannot be compared on this page; open the runs to see them.
