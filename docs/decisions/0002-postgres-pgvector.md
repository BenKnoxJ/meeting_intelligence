# 2. Postgres with pgvector as the only datastore

Status: accepted

## Context

The app stores meetings, transcript chunks and extracted items (relational data) and needs vector search over chunk embeddings.

## Decision

One Postgres database with the pgvector extension, run through Docker Compose. Also considered: Pinecone, Qdrant, Chroma, Weaviate.

## Consequences

No separate vector database to run. pgvector easily handles this scale (thousands of vectors). A dedicated vector store only becomes worth it at millions of vectors and high query load.
