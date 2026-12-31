# Knowledge base
link: #/knowledge

## What the Knowledge base is
words: my documents upload rag own files company policy use case private data dastavez
The **Knowledge base** holds your own trusted documents. Paste a fact there, and it tells you if the fact is true according to your documents, or what they really say, with the file and page. The Hallucination check can also use them for a whole AI answer.

Use it for facts that Wikipedia does not know: company rules, product details, course material.

Example: upload your leave policy. Then check the AI answer "Employees get 30 days of paid leave". If the policy says 24 days, the claim is **Contradicted**, with "leave-policy.pdf, page 2" as the source.

It is separate from the AI guide's own knowledge. The guide does not read your documents, and your documents are used only for your own checks.

## Add documents
words: upload pdf txt file size format paste text delete document how to add supported formats csv json html
1. Open **Knowledge base**.
2. Drop files into the box, or paste text and give it a title.
3. Under **Check a fact**, paste one fact or ask a question.
4. For a whole AI answer, open **Hallucination check** and choose "Wikipedia, then my documents" or "My documents only".

Allowed files: PDF, TXT, Markdown, CSV, TSV, JSON, JSONL and HTML. Up to 10 MB each and 50 documents per account.

Scanned PDFs have no text, so they need text recognition (OCR) first. Hindi text in PDFs can come out wrong; use TXT or pasted text for it.

Documents stay until you delete them. Only the text is stored, not the original file.

## Check a fact against your documents
words: verify fact true false right fact compare my document pdf question answer paste fact own knowledge base result
1. Open **Knowledge base** and add a document.
2. Paste a fact under **Check a fact**. You can also choose one document to check it in.
3. Click **Check this fact**.

The result is one of these:
- **True**: your document says the same.
- **Wrong**: your document says something else. You see the right fact.
- **Not available in this database**: your documents do not cover it, or the text is too vague to check, such as "he was the head of it". There is no guess.
- **Answer**: you asked a question, and this is what your document says.

Below it you see the passages that prove it, with the file and page. **Just search, no AI** shows only the passages and costs no AI request.

Example: the policy says 24 days of leave. "Employees get 30 days of leave" is **Wrong**, and the right fact is "Employees get 24 days of leave".

A check needs two AI requests, one to rewrite and one to compare, and sometimes one or two more. A vague text needs only one. The limit is 50 checks a day.

## How document search works
words: chunking passages 600 characters bm25 vector database retrieval technical embeddings hybrid semantic keyword search
Documents are cut into passages of up to 600 characters. A passage never crosses a heading, never cuts a sentence in half, and remembers its headings and page. Table rows keep the names of their columns.

Before the search, the AI rewrites your text in clear words: "PM" becomes "Prime Minister", and spelling mistakes are corrected. You see it as **We read it as**. It never corrects the fact itself: the result is about what you wrote.

Every passage is stored with a vector, a list of 256 numbers that stands for its meaning. The vectors are made inside this server, so that costs nothing.

The search is **hybrid**. The semantic search compares meanings, so "vacation" finds "holiday entitlement". The keyword search (BM25) finds exact names, codes and numbers. Passages that are high in both lists come first.

The best five passages go to the judge model, which may use only those. Our code then checks its answer against them. Nobody else's documents are ever searched.

The semantic search knows English only. Hindi documents are found by their words, and a fact in another language is translated in the same step that rewrites it.
