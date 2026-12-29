# Knowledge base
link: #/knowledge

## What the Knowledge base is
words: my documents upload rag own files company policy use case private data dastavez
The **Knowledge base** holds your own trusted documents. The Hallucination check can then compare AI answers with them and name the exact file and page.

Use it for facts that Wikipedia does not know: company rules, product details, course material.

Example: upload your leave policy. Then check the AI answer "Employees get 30 days of paid leave". If the policy says 24 days, the claim is **Contradicted**, with "leave-policy.pdf, page 2" as the source.

It is separate from the AI guide's own knowledge. The guide does not read your documents, and your documents are used only for your own checks.

## Add documents
words: upload pdf txt file size format paste text delete document how to add supported formats csv json html
1. Open **Knowledge base**.
2. Drop files into the box, or paste text and give it a title.
3. Use **Test retrieval** to type a claim and see which passages would be found.
4. On **Hallucination check**, choose "Wikipedia, then my documents" or "My documents only".

Allowed files: PDF, TXT, Markdown, CSV, TSV, JSON, JSONL and HTML. Up to 10 MB each and 50 documents per account.

Scanned PDFs have no text, so they need text recognition (OCR) first. Hindi text in PDFs can come out wrong; use TXT or pasted text for it.

Documents stay until you delete them. Only the text is stored, not the original file.

## How document search works
words: chunking passages 900 characters bm25 index retrieval technical embeddings vector
The text is cut into passages of about 900 characters that overlap a little and end at a paragraph or sentence. Page numbers are kept.

BM25 search then finds the passages that share the most telling words with the claim. It works offline, costs nothing and handles Hindi. It matches words and not meanings, so "holiday" does not find "leave".

The best four passages go to the judge model, which may use only those. Nobody else's documents are ever searched.
