# Meeting Intelligence

A conversational assistant for your meetings. Upload speaker-labelled transcripts, then ask about what was discussed, what was decided, and who owns which action item. Every answer comes from the transcripts and cites its sources.

Built for the Newpage Solutions AI FDE assignment. Technical decisions and their trade-offs are recorded as ADRs in [docs/decisions](./docs/decisions).

---

## Quick start

_(to be completed. Target: copy `.env.example` to `.env`, add two API keys, `docker compose up`, open localhost:3000)_

## Architecture overview

_(to be completed: diagram plus a walkthrough of the pipeline, ingest to retrieval to answer, all in one Next.js app with a single Postgres database)_

## RAG approach and decisions

How each part of the pipeline works and why it was built that way. The alternatives considered for each choice are in the [decision records](./docs/decisions).

### Chunking
Transcripts are grouped into speaker turns, then packed into chunks of around 1000 characters. Chunks don't split mid sentence where possible (a single sentence longer than a whole chunk still has to be cut). Each new chunk starts with the last thing said in the previous one so context isn't lost at the boundary, unless that turn is too long to be worth repeating. Speaker names are written into the chunk text so the model can see who said what. The full reasoning and the alternatives I considered are in [ADR 011](./docs/decisions/0011-chunking-strategy.md).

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

I used Claude Code as my coding assistant throughout. It wrote code with me, but it never made a decision on its own. Every step had a stop point where I reviewed what was proposed, made the call, and wrote the decision record myself before we built on top of it.

For reviews I used a workflow I already trust in production and that has proven itself many times, my Critic, Sentinel and Scribe agents.

- Critic is my code review agent. It reads the full diff on every PR and checks correctness, test coverage and consistency with the rest of the codebase, with findings by severity and a clear verdict.
- Sentinel is my security review agent. It runs after Critic with a fixed coverage list it has to complete every time, a line by line security review, static analysis and secret scanning, and it checks that earlier findings were actually fixed.
- Scribe is my documentation agent. It writes up the review record on the PR so the history of what was found, fixed and verified is there for anyone to read.

Nothing merges until the chain has passed it, and I do every merge myself. This is how I keep the code to a consistent standard. The standard is written into the agents checklists and gets applied to every PR the same way, it never depends on me being sharp at 11pm.

It earned its keep straight away. On PR 1 Critic found two real bugs before merge, an email field that rejected null values and an empty participants list that skipped its fallback. I fixed both with tests on the same PR, and Sentinel verified the fixes before it approved. The whole exchange is in the PR history.

Nothing gets committed on trust either. Before each commit, a separate review agent with no context on how the code was written reads the full change and reports what it finds, and I review and sign off every document and decision record myself before it goes in. The PR chain then runs on top of that.

## What I'd do differently with more time

_(to be completed)_

## Screenshots

_(to be completed)_
