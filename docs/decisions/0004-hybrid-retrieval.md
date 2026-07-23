# ADR 004 - Hybrid retrieval

Decision: Combining Postgres full text search (over the transcript text) with pgvector similarity.

Reason: Vector search matches on meaning, which is great for similarity, but it doesn't do much for things like names or dates, product info etc. So by combining the two we are allowing for typical keyword search (Postgres full text ranking is not true BM25, but at this corpus size that difference doesn't really matter) while also allowing for a way to evidence a strong retrieval system.
