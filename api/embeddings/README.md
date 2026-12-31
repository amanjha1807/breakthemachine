# Vector model of the AI guide and the Knowledge base

`src/guide/embed.js` uses these two files to turn a text into a vector, for the AI guide and for the user's documents (`src/rag/vectors.js`).

- `vocab.txt`: 29,528 word pieces, one per line.
- `vectors.bin`: one row of 256 int8 numbers per word piece, then one float32 scale per row.

They were made from [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish Lab (MIT licence), with the vectors rounded to 8 bits so that the file is 7.7 MB instead of 30 MB. The model understands English only, which is why other languages are translated first. If you replace it, also change `VECTOR_MODEL` in `src/rag/vectors.js`, so that stored documents get new vectors.
