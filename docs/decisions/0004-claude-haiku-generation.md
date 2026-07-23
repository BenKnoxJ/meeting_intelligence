# 4. Claude Haiku 4.5 for answer generation

Status: accepted

## Context

The assistant answers questions from retrieved transcript chunks. The main risk in RAG is the model inventing an answer when the retrieved context is weak.

## Decision

Claude Haiku 4.5, set in config so the model can be swapped in one line. Also considered: Claude Sonnet, OpenAI models.

## Consequences

Fast, cheap responses. In a model evaluation I ran at work (69 real inputs, 5 scoring axes), Haiku 4.5 refused to invent answers on thin inputs while a competitor model fabricated most of its output, so I trust it for grounded Q&A. A larger model would synthesise better across meetings; swapping up is a config change.
