# 3. Hybrid retrieval: full-text search plus vector similarity

Status: accepted

## Context

Vector search is weak on exact tokens like people's names, product names and dates. Those come up constantly in questions about meetings.

## Decision

Combine Postgres full-text search with pgvector similarity and merge the two ranked lists. Also considered: vector-only search, and adding ElasticSearch for BM25.

## Consequences

Better retrieval on names and exact terms with no extra infrastructure. Postgres full-text ranking is not true BM25, but at this corpus size the difference is marginal.
