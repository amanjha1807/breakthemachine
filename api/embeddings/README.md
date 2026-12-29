# Vector model of the AI guide

`src/guide/embed.js` uses these two files to turn a question into a vector.

- `vocab.txt`: 29,528 word pieces, one per line.
- `vectors.bin`: one row of 256 int8 numbers per word piece, then one float32 scale per row.

They were made from [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish Lab (MIT licence), with the vectors rounded to 8 bits so that the file is 7.7 MB instead of 30 MB. The model understands English only, which is why the guide translates other languages first.
