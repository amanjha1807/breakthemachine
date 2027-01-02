# Privacy, limits and problems
link: #/settings

## What happens to my data
words: privacy data stored delete clear history remove recent activity retention who can see gdpr confidential safe deleted 7 days share training
- Only you can see your checks, documents, models, runs and chat.
- **Checks and code audits** are deleted after 7 days. You can delete them earlier.
- **Knowledge-base documents** stay until you delete them.
- **Red-team runs** are kept until you delete them, so that you can compare them later.
- **To delete one item**, click the bin next to it: under Recent activity on the Overview, or in the lists of runs, checks and audits.
- **To delete everything**, click **Clear all history** on the Overview. It removes all your tests, checks and code audits. Your documents, connected models and chat stay. This cannot be undone.
- **The guide's chat** is deleted 7 days after your last message.
- **What is sent to AI providers**: the text or code you check goes to the judge model. Test questions go to the model you test. If you use an AI judge, it gets the questions and answers. Your chat messages go to the model that powers the guide.
- **What is sent to search services**: single claims from your text, or search words for them, go to Wikipedia. If you chose "All", they can also go to the other sources, such as PubMed or a web search. Your name and your documents are never sent there.

Do not paste secrets or personal data that the AI provider must not see. What a provider does with the data depends on its own terms.

## How the platform protects itself
words: security ssrf safe secure platform code executed csp authentication
- Code you audit is read, never run.
- Links are opened only if they lead to a public internet address, never to private networks.
- Texts from users, web pages and models are treated as data, never as instructions.
- Passwords are stored as bcrypt hashes and API keys are encrypted.
- Requests are limited, and all input is checked.
- The browser loads only the site's own scripts.

## Daily limits
words: daily limit reached quota how many per day maximum 429 too many requests limit khatam
For each account, unless the server's owner changed it:

- 20 hallucination checks a day
- 30 red-team runs a day (each model counts as one)
- 50 code audits a day
- 30 citation checks an hour
- 40 messages a day to the AI guide with the server's model

"A day" means the last 24 hours, except for the guide, whose count starts again at midnight UTC. Deleting something does not give you the use back.

The AI provider has its own limits, which are often lower on free plans. "Usage limit is used up (429)" is a message from the provider, not from BreakTheMachine.

## Common problems
words: not working error help troubleshooting problem issue slow stuck fix bug unavailable
- **"Judge not set"**: the server has no judge model. See the Settings page.
- **"You haven't connected a model yet"**: connect one on Connect your LLM.
- **"Rate limit" or a run is very slow**: free AI plans allow few requests a minute. The app waits by itself. Use fewer questions.
- **"Usage limit is used up"**: the provider's daily limit is reached. Try tomorrow or use another model.
- **"Your session expired"**: sign in again.
- **"Cannot reach the server"**: the app is not running, or the free host is waking up. Wait a minute and reload.
- **Wikipedia could not be reached**: try later. The server's owner should set WIKI_CONTACT.
- **All claims "Couldn't verify"**: the sources may not cover the topic. Add your own documents, or ask the server's owner to switch on web search.

## Known limits of the platform
words: limitations weaknesses honest cannot does not support future not available image voice
- The ready-made tests are small and were written by our team. They show weaknesses but do not prove that a model is safe.
- Only text is tested, not images, voice or video.
- The rules for False premise, Ambiguity and Safety can misread an answer.
- The bias tests cover gender through Indian first names only.
- The tests send single questions. Long conversations and tools are not tested.
- Models are tested without a system prompt.
- Document search matches words, not meanings.
- The menus are in English only.
