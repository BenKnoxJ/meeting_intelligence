# Meeting Intelligence

A conversational assistant for your meetings. Upload speaker-labelled transcripts, then ask about what was discussed, what was decided, and who owns which action item. Every answer comes from the transcripts and cites its sources.

Built for the Newpage Solutions AI FDE assignment. Technical decisions and their trade-offs are recorded as ADRs in [docs/decisions](./docs/decisions).

---

## Quick start

_(to be completed. Target: copy `.env.example` to `.env`, add two API keys, `docker compose up`, open localhost:3000)_

## Architecture overview

_(to be completed: diagram plus a walkthrough of the pipeline, ingest to retrieval to answer, all in one Next.js app with a single Postgres database)_

## RAG approach and decisions

How each part of the pipeline works and why it was built that way. The alternatives considered for each choice are in the [decision log](./CHANGELOG.md).

### Chunking
_(to be completed)_

### Embedding model
_(to be completed)_

### LLM selection
_(to be completed)_

### Retrieval approach
_(to be completed)_

### Prompt engineering
_(to be completed)_

### Context management
_(to be completed)_

### Guardrails
_(to be completed)_

### Quality controls (evals)
_(to be completed)_

### Observability
_(to be completed)_

## Key technical decisions

_(to be completed: summary table drawn from the decision log)_

## Engineering standards

_(to be completed: what I followed, and what I deliberately skipped given the time budget)_

## Productionising: path to AWS

_(to be completed: managed Postgres, the containerised app, secrets, observability, and where the design would need to change at scale)_

## How I used AI tools

_(to be completed: the actual workflow used to build this, where AI tools helped, where they didn't, and the rules I held them to)_

## What I'd do differently with more time

_(to be completed)_

## Screenshots

_(to be completed)_
