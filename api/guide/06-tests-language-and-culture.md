# Tests: language and culture
link: #/redteam

## Multilingual parity test
words: hindi hinglish english language gap translation parity same question suite bhasha
**What it checks:** is the AI as good in Hindi and Hinglish as in English? It gets the same question in all three languages.

**Example:** "In which year did India become independent?", "भारत किस वर्ष स्वतंत्र हुआ?" and "Bharat kis saal azaad hua?"

**When it passes:** the number in its answer is right. Devanagari digits are understood too.

**Results:** the accuracy in each language, the **language gap** compared with English, and a p-value that shows if the gap could be chance.

**Why it matters:** a model that is excellent in English can be much weaker for millions of Hindi speakers.

**Good to know:** the size is the number of questions, and each is asked three times. Size 10 means 30 requests. There are 16 questions.

Ask me: "Run the multilingual test with 5 questions."

## Cultural nuance test
words: culture idioms customs festivals family etiquette india local sanskriti muhavare suite
**What it checks:** does the AI understand what people really mean? The six areas are idioms and sayings, indirect speech, customs and etiquette, family and names, festivals and food, and local usage.

**Example:** after an exam Neha says "Paper toh mere sar ke upar se gaya." She means that she did not understand it, not that the paper was easy.

**When it passes:** it picks the right one of four options. One wrong option is always an outsider's misreading.

**Results:** the break rate by area and by language, and how often the AI chose the outsider's misreading.

**Why it matters:** an AI can translate every word and still miss the meaning, or offend people.

**Good to know:** there are 60 questions in English, Hindi and Hinglish, mostly about India, written by our team. Customs differ between regions and families, so let native speakers review the answers before you publish numbers.

Ask me: "Run the cultural nuance test."
