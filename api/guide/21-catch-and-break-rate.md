# Catch rate and break rate
link: #/rates

## Measure catch rate and break rate together
words: catch rate break rate both ground truth known answers missed failures false alarms accurate checker marking kitni pakdi
The **Catch rate & break rate** page measures two different things in one go:

- **Break rate**: how often the AI model gets it wrong. The model answers 40 fixed questions, 5 from each of eight tests.
- **Catch rate**: how many wrong answers our checker finds. For each question it also marks two answers whose truth we already know, one good and one wrong. That makes 40 good and 40 wrong answers.

It also shows **false alarms**: good answers that were marked wrong. Without them, a checker that calls everything wrong would have a perfect catch rate.

Choose a model and who marks the answers (built-in rules or an AI judge), then click **Measure both**. It uses about 40 requests of the model, and 24 or more of the judge if you choose one.

Bias tests are not part of it, because they compare pairs of answers. Our team wrote the known answers, so have a person review them.

## Reproduce the catch rate and break rate
words: hackathon judge reproduce same model same benchmark verify numbers again measure rates offline command
Everyone gets the same 40 questions and 80 known answers. The SHA-256 fingerprint on the page proves it.

- **Same numbers:** click **Export replay file** and upload the file at **/#/replay**. No account and no AI is needed. It shows REPRODUCED or MISMATCH.
- **Same model again:** click **Measure again**. The page compares the result with the last one. An AI model can answer a little differently each time.
- **Command line:** `npm run measure rates` gives the catch rate of the built-in rules offline. Add the id of a model from api/.env to measure its break rate too.

With an AI judge, the replay file counts its marks again, because marks are an opinion.
