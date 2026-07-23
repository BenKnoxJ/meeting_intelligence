# 1. TypeScript and Next.js in a single repo

Status: accepted

## Context

The assignment needs a fullstack web app: an ingestion pipeline, a retrieval layer and a chat UI, built in 2 days.

## Decision

Build the whole thing in TypeScript on Next.js (App Router), in one repo. Also considered: a Python FastAPI backend with a separate frontend.

## Consequences

One language, one repo, one thing to deploy. I give up Python's larger AI library ecosystem, which this project doesn't need because the pipeline is thin.
