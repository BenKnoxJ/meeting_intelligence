# 6. No orchestration framework

Status: accepted

## Context

The pipeline is parse, chunk, embed, store, retrieve, answer. There is one branch point (structured questions vs open questions).

## Decision

Plain typed functions. Also considered: LangGraph, LlamaIndex.

## Consequences

The code is easy to read, debug and test. If this grew into multi-step agent workflows, a framework would be worth revisiting.
