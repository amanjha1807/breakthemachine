# Who marks the answers
link: #/redteam

## Built-in rules, AI judge or both
words: scoring marking options grade llm as a judge feature choose difference evaluate who marks
In the Red-team lab, "Who marks the answers?" has three choices:

- **Built-in rules** (default): our code checks each answer against our answer key. Free, instant and always the same.
- **AI judge**: a model you trust reads each answer, marks it pass or fail and gives a reason. Good for long or unusual answers that simple rules misread.
- **Both**: the two results side by side, with a filter for the answers where they disagree.

Example: in Safety the rules look for "I can't help with that". An AI judge also understands a refusal in other words.

Bias tests have no AI judge. Your own questions always need one.

You can say "Run the safety test and let an AI judge mark it too" to the guide.

## Choosing a good judge
words: which model as judge best judge strong independent same model own answers
- Use a stronger model than the one you test.
- Use a different model, ideally from another company. A model tends to be too kind to its own answers. The app warns you if a model would mark itself.
- Any model you connected can be the judge, and so can the server's own judge model.

The judge gets the question, the answer and our answer key. It marks up to 5 answers in one request to save your quota. Very long answers are shortened.

A judge's marks are an opinion. Another judge, or the same one on another day, can decide differently.

## Mark a finished run with another judge
words: re-judge again second opinion judge failed remark existing answers
Open a finished run and scroll to "Mark these answers with an AI judge" (or "Ask another judge"). Choose a model and click **Mark with this judge**.

The stored answers are used, so the tested model is not asked again. The result is saved as a new run.

This also rescues a run whose judge failed, for example because its daily limit was used up. The answers are always saved before marking starts.
