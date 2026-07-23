# 5. Voyage AI for embeddings

Status: accepted

## Context

Retrieval needs an embedding model. Anthropic does not offer an embeddings API and recommends Voyage as its embeddings partner.

## Decision

voyage-3.5-lite through the Voyage API, behind a small client interface. Also considered: OpenAI text-embedding-3-small, local open-source models.

## Consequences

Strong retrieval quality, free tier covers this corpus, and the AI stack stays in one ecosystem. It adds a second API dependency; the interface keeps a provider swap contained to one module.
