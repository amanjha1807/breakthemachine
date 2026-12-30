# Code security audit
link: #/code

## What the Code security audit is
words: code scanner vulnerability security audit ai written code bugs use case module 3 surakshit code
The **Code security audit** finds security problems in code, especially code written by an AI. It reads JavaScript, TypeScript and Python.

For each problem you see how serious it is, the file and line, the CWE number (a standard list of weaknesses), why it matters and how to fix it.

Use it before you use or publish AI-written code.

Example: `db.query("SELECT * FROM products WHERE name = '" + req.query.q + "'")` is reported as SQL injection (critical, CWE-89), because a visitor could change the database command.

Your code is only read, never run.

## How to audit code
words: steps upload folder github repository paste code scan how to import repo
1. Open **Code security audit**.
2. Choose where the code comes from: **Paste code**, **Upload files**, **Upload folder** or **GitHub repository**.
3. Choose **AI security agent** or **Static scan**.
4. Start the audit. With the agent you can watch each step.
5. Read the findings, and download the fixes as a .patch file if the agent made any. Apply it with `git apply`.

Limits: 150 files, 200 KB per file, 1.5 million characters in total, 20,000 characters for pasted code, and 50 audits a day. Folders such as node_modules are skipped.

Private GitHub repositories work only if the server's owner has set a GITHUB_TOKEN that may read them.

## Static scan or AI security agent
words: agent vs static difference mode rules eslint which mode agentic
**Static scan** is quick and needs no AI. It uses 21 line rules, 4 whole-file checks, and the ESLint security plugin for JavaScript.

**AI security agent** first runs the same scanners. Then an AI investigates the riskiest files (4 by default) step by step: it maps the code, follows user input to dangerous calls, reads suspicious parts, reports problems and writes fixes.

- A finding counts only if the agent quotes code that is really on that line. Others are rejected.
- Each fix is scanned again. "Fix confirmed by a second scan" means that the problem is gone and no new serious one appeared. "Please review this fix yourself" means that no scanner covers this problem.

The agent needs the server's judge model and many more requests. Use the static scan first if you have few.

## What the code audit can find
words: list vulnerabilities rules sql injection xss idor secrets cwe detect types checks csrf authentication
- **Secrets in code**: passwords, API keys
- **Injection**: SQL, NoSQL, shell commands, eval, cross-site scripting (XSS)
- **Access problems**: routes without login, records fetched without an owner check (IDOR), JWT accepted without verification
- **Unsafe data handling**: unsafe deserialisation, path traversal, open redirects, mass assignment, full user records in responses
- **Weak protection**: MD5 or SHA-1, predictable random tokens, plain-text passwords, switched-off TLS checks, CORS open to everyone
- **Other**: debug mode, secrets in logs, missing error handling, login or OTP routes without a rate limit

A clean result does not prove that code is safe. It does not replace a review by a person.

## Security grade and severity
words: risk score grade a b c d f severity critical high medium low meaning
**Severity** of a finding:
- **Critical**: exploitable now
- **High**: serious risk
- **Medium**: should be fixed
- **Low**: hardening

Critical and high findings are called **blocking**.

The **security grade** sums up all findings: A means that nothing was found, then B, C, D and F. The more findings and the more serious they are, the worse the grade. After the agent's fixes you also see the new grade.
