# ADR 006 - Voyage AI for embeddings

Decision: Using voyage-4-lite with the Voyage API for embeddings.

Reason: Anthropic doesn't offer an embeddings API but they do recommend Voyage as its embeddings partner. As we will be using the Anthropic API for the language model, it makes sense to use Voyage for embeddings to keep it in one ecosystem. I'm using the free tier due to this being a small scale tech test project. I also considered OpenAI's embedding models (the usual default) and local open source models, but saw no reason to add a second ecosystem or lose retrieval quality for a project this size.
