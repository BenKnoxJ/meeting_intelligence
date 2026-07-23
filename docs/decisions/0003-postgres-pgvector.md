# ADR 003 - Postgres with pgvector

Decision: One Postgres database with the pgvector extension, run through Docker, instead of a dedicated vector DB like Pinecone or Qdrant.

Reason: The data is relational and needs a vector search. Postgres does both and it's something that I have used previously. It saves having to manage multiple DBs. At this scale I think it's the better choice as it's not going to be a feature rich application, however, if this app were to grow into something bigger, multi tenant, with millions of vectors and a really heavy query load, then we would probably opt for a dedicated vector DB instead.
