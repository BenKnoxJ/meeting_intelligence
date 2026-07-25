# ADR 012 - Embeddings and ingestion

Decision: Embedding chunks with Voyage, using the model set in config. Plain fetch call, no SDK. Batched under 8000 tokens a request and paced under 10k tokens a minute. If the API says slow down, wait and retry once. Wrong vector count or size fails the upload. A meeting and its chunks save in one transaction.

Reason: ADR 006 covers why Voyage. This one is about how the ingest works. The 1024 dimensions match the database column. The free tier has real rate limits so I stay inside them. A big transcript just takes longer, and on a paid tier the pacing never kicks in. I fail loud on a bad vector response so bad data never gets stored. I used a transaction because a half ingested meeting is worse than a failed one. I skipped the SDK because it's about 20 lines of fetch, not worth a dependency. Known trade off: upload the same file twice and you get the meeting twice, there's no duplicate detection yet.
