# Benchmarks and proof
link: #/proof

## What the Benchmarks page is
words: benchmark proof accuracy of platform catch rate false positive precision reliable trust how accurate praman
The **Benchmarks & proof** page (**Proof** in the menu) tests our own checkers. A tool that judges AI must show how accurate it is.

It uses examples whose right answer is known:
- **Code security auditor**: 24 vulnerable and 12 clean code snippets, measured live each time you open the page.
- **Hallucination detector**: 12 short texts, 6 of them with one planted mistake.
- **Citation verifier**: 8 citations, 3 of them fake or wrong.

You see the **catch rate** (problems found), the **false-positive rate** (false alarms) and the **precision** (how many alarms were real), each with a 95% confidence interval.

The last two need the judge model; click **Run benchmark**. These sets are small and were made by our team, so treat the numbers as a first check.

## Check a replay file
words: verify replay reproduce export run proof judges public page mismatch reproduced kaise verify
To prove that a red-team result is real:

1. Open a finished run and click **Export replay file**.
2. Upload the file under **Proof**, or on the public page **/#/replay**, where no account is needed.
3. The server makes the questions again from the seed, checks the dataset fingerprint and marks the stored answers again.

**REPRODUCED** means that everything matches. **MISMATCH** means that something was changed or the test has a newer version.

No AI model is called and nothing is stored. Marks from an AI judge are only counted again, because they are an opinion. Bias and all other tests can be checked.

Offline: put the files in api/runs/ and run `npm run reproduce`.
