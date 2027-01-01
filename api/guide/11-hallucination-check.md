# Hallucination check
link: #/verify

## What the Hallucination check is
words: hallucination detector fact check verify ai answer truth sach jhooth use case tathya module 1
The **Hallucination check** tells you which facts in an AI answer are true, wrong or not provable. Each fact is compared with Wikipedia, your own documents and more trusted sources, and the exact source is shown.

Use it before you trust, publish or forward something an AI wrote.

Example: paste "The Eiffel Tower is in Paris. It was completed in 1925." The first claim is **Supported**. The second is **Contradicted**, with the correct fact: it was completed in 1889. Both show the Wikipedia passage.

The Red-team lab is different: it asks a model prepared questions. The Hallucination check looks at a text you already have.

## How to check an AI answer
words: steps how to verify text paste check facts use kaise check kare
1. Open **Hallucination check**.
2. Paste the AI answer, 20 to 12,000 characters, in English, Hindi or Hinglish. You can also click a sample.
3. Choose the **evidence source**: all sources (default), Wikipedia only, or my documents only.
4. Choose the **Wikipedia language**, English or Hindi.
5. Click **Check it**. It usually takes 10 to 60 seconds, and longer on a free AI plan.

You can print the report, save it as PDF, download it as JSON or delete it.

If the text contains links, up to 5 of them are checked too.

## Supported, Contradicted, Couldn't verify
words: could not verify mean verdict meaning label result insufficient evidence not checkable correct fact
- **Supported**: a source says the same.
- **Contradicted**: a source clearly says something else. The correct fact is shown when the source states it.
- **Couldn't verify**: no source was found that proves or disproves it. This does not mean that it is false.
- **Other lines, not searched**: lines without a fact, such as a greeting or "Paris is the most beautiful city". They are listed separately below the facts. Advice is checked, through the fact behind it.

There is no single truth score on purpose: one wrong sentence does not make a whole answer false. "Evidence coverage" shows how many facts got a clear verdict.

## How the Hallucination check works
words: pipeline technical steps extract claims retrieve evidence wikipedia grade rules architecture internally
1. **Find the facts**: the judge model reads the whole text and picks out only the facts worth looking up. Only these are searched, never the whole paragraph. Advice is turned into the fact behind it: "rest if you have a fever" becomes "rest helps the body recover from a fever". Each fact shows the sentence it came from. All other lines are shown separately and are not searched. Code drops a fact with a number that is not in your text.
2. **Look for proof**: the app looks up the Wikipedia article about each claim's subject, and searches for related articles. If that gives no clear answer, it searches your documents and then the other sources.
3. **Decide**: the judge model compares the claim with those passages only, not with its own memory. It must name the passage it used.
4. **Double-check**: plain code then checks the verdict and can only make it more careful. For example, "Supported" becomes "Couldn't verify" if a number in the claim is not in the source. For "Contradicted", the judge must copy the wrong words from the claim. If its reason does not fit the claim, it is asked once more, and then the claim becomes "Couldn't verify".

The correct fact is shown only if the cited source really contains it. So the app does not invent corrections. If the first source shows that the claim is wrong but not what is right, the app looks up one more Wikipedia article for the correct fact.

## Which sources are searched
words: sources google tavily brave pubmed europe pmc who medlineplus crossref fact check politics political web search api medical health research kahan se kaun se source
Wikipedia always comes first. If it has no clear answer and you chose "All", your documents are next, and then the sources that fit the claim:

- **Health**: WHO fact sheets, MedlinePlus, PubMed and Europe PMC.
- **Science and research papers**: Europe PMC and Crossref, which knows who published what, where and when.
- **Politics and viral news**: Google Fact Check, a database of published fact-checks. It includes Indian fact-checkers such as BOOM, Alt News and Factly.
- **Everything else, and as an extra**: a web search with Tavily, or with Brave if Tavily finds nothing.

WHO, MedlinePlus, PubMed, Europe PMC and Crossref work without a key. The other three need a key from the person who runs the server. The Settings page shows which ones are on. Google's own web search is not included, because Google closed that service.

Retracted studies are left out, and studies that nobody has reviewed yet are marked as preprints. Social media is never used as proof.

## Limits of the Hallucination check
words: limit wrong verdict accuracy maximum at most how many claims checked 15 per day mistakes problem not working failed could not verify everything
- Up to 15 facts are checked in one text. Split longer texts.
- You can run 20 checks a day, unless the server's owner changed it.
- No source knows everything, for example your company's rules. Add your own documents for those.
- A single study or website can be wrong. The report names the source, so you can judge it yourself.
- The judge model can make mistakes, so open the source for anything important.
- It needs the server's judge model. If the top bar says "Judge not set", checks fail until it is set up.
- One check uses one request to find the facts (one more if advice was skipped) and one or two for each fact (one more when Wikipedia has no clear answer, one more when an answer of the judge is sent back, and one more when the correct fact has to be looked up), which matters on free plans.
- Checks are deleted after 7 days.
