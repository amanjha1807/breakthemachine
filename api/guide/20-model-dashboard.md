# Model dashboard
link: #/dashboard

## What the Model dashboard shows
words: model dashboard one model all tests score summary strengths weakness weakest strongest progress
The **Model dashboard** shows everything about one model on one page. Pick a model at the top to see:

- its break rate over all tests, how many tests are done, and its weakest and strongest test
- **What to improve first**: up to three tests with a break rate above 10%, or with a real bias, and the first steps to fix each
- **Results by test**: the latest run of each test, the weakest first. "Since the last run" compares it with your earlier run, if that had the same questions (same seed and size)
- the tests that this model has not had yet. Click one to start it

**Doing well** means a break rate of 10% or less, **Needs work** is above 10%, and **Weak** is above 30%. These limits are a rough guide: for safety, look into every failure.

With two or more tested models, a table at the bottom shows them side by side. For a fair comparison on the same questions, use **Model comparison**.
