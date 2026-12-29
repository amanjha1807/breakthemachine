# The AI guide's knowledge base

These files are everything the AI guide knows about BreakTheMachine. It answers only from them.

To change what the guide says, edit a file here and restart the server. Nothing has to be re-indexed.

- One file per subject. `# Title` starts the file, and each `## Heading` is one passage that can be found on its own.
- `link:` under the title is the page of the app that the "Open" button leads to.
- `words:` under a heading lists other words people may use for it (also in Hindi or Hinglish). They help the search and are never shown.
- Keep a section under 1,800 characters, and make it understandable without the sections around it.
- `npm test` checks the format, that every test of the red-team lab and every page of the app is covered, and that about 100 example questions find the right section (`test/guide-questions.js`). Add a question there when you add a section.
