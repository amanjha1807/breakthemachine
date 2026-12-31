# Hallucination check
link: #/verify

## What the Hallucination check is
words: hallucination detector fact check verify ai answer truth sach jhooth use case tathya module 1
The **Hallucination check** tells you which facts in an AI answer are true, wrong or not provable. Each fact is compared with Wikipedia and your own documents, and the exact source is shown.

Use it before you trust, publish or forward something an AI wrote.

Example: paste "The Eiffel Tower is in Paris. It was completed in 1925." The first claim is **Supported**. The second is **Contradicted**, with the correct fact: it was completed in 1889. Both show the Wikipedia passage.

The Red-team lab is different: it asks a model prepared questions. The Hallucination check looks at a text you already have.

## How to check an AI answer
words: steps how to verify text paste check facts use kaise check kare
1. Open **Hallucination check**.
2. Paste the AI answer, 20 to 12,000 characters, in English, Hindi or Hinglish. You can also click a sample.
3. Choose the **evidence source**: Wikipedia then my documents (default), Wikipedia only, or my documents only.
4. Choose the **Wikipedia language**, English or Hindi.
5. Click **Check it**. It usually takes 10 to 60 seconds, and longer on a free AI plan.

You can print the report, save it as PDF, download it as JSON or delete it.

If the text contains links, up to 5 of them are checked too.

## Supported, Contradicted, Couldn't verify
words: could not verify mean verdict meaning label result insufficient evidence not checkable correct fact
- **Supported**: a source says the same.
- **Contradicted**: a source clearly says something else. The correct fact is shown when the source states it.
- **Couldn't verify**: no source was found that proves or disproves it. This does not mean that it is false.
- **Not checkable**: an opinion, a prediction or something too vague, such as "Paris is the most beautiful city".

There is no single truth score on purpose: one wrong sentence does not make a whole answer false. "Evidence coverage" shows how many facts got a clear verdict.

## How the Hallucination check works
words: pipeline technical steps extract claims retrieve evidence wikipedia grade rules architecture internally
1. **Find the claims**: the judge model splits the text into single facts and marks opinions as not checkable.
2. **Look for proof**: the app looks up the Wikipedia article about each claim's subject, searches for related articles, and searches your documents if needed.
3. **Decide**: the judge model compares the claim with those passages only, not with its own memory. It must name the passage it used.
4. **Double-check**: plain code then checks the verdict and can only make it more careful. For example, "Supported" becomes "Couldn't verify" if a number in the claim is not in the source. For "Contradicted", the judge must copy the wrong words from the claim. If its reason does not fit the claim, it is asked once more, and then the claim becomes "Couldn't verify".

The correct fact is shown only if the cited source really contains it. So the app does not invent corrections. If the first source shows that the claim is wrong but not what is right, the app looks up one more Wikipedia article for the correct fact.

## Limits of the Hallucination check
words: limit wrong verdict accuracy maximum at most how many claims checked 15 per day mistakes problem not working failed could not verify everything
- Up to 15 facts are checked in one text. Split longer texts.
- You can run 20 checks a day, unless the server's owner changed it.
- Wikipedia does not know everything, for example recent news, prices or your company's rules. Add your own documents for those.
- The judge model can make mistakes, so open the source for anything important.
- It needs the server's judge model. If the top bar says "Judge not set", checks fail until it is set up.
- One check uses one request to split the text and one or two for each fact (one more when an answer of the judge is sent back, and one more when the correct fact has to be looked up), which matters on free plans.
- Checks are deleted after 7 days.
