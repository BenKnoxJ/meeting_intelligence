# Go-live audit

Before calling this finished I ran a full audit of the final code from four angles: does the pipeline actually work end to end, is it safe to publish, do the docs tell the truth, and does it cover what the assignment asked for. This page records what was checked, what was found, and what was done about it.

Note: this audit is from 25 July, when there were 18 decision records. Five more landed the same day, 019 to 023, after this was written.

## What was checked

- Every pipeline stage re-read and probed with hostile input: parsing, chunking, format normalisation, embeddings, extraction, ingestion, retrieval, answering, the API routes and the interface.
- Security: secrets in the whole git history, injection surfaces, error leakage, the fictional demo data, and every previously accepted risk re-judged.
- Documentation: every claim in all 18 decision records, the changelog and the guardrails page verified against the code.
- The assignment brief walked line by line against the repo.

## Found and fixed

- The Docker quick start was broken three ways: the image build referenced a deleted folder, the database schema was never applied, and the runtime image could not apply it. The image now applies the schema on boot and the compose path was rebuilt and proven.
- One demo domain turned out to belong to a real company's live website and another was freely registrable. All fictional domains now use reserved .example addresses that cannot exist.
- Pasted transcripts with wrapped lines silently lost the wrapped text. Continuation lines now join the speaker above them, but only when they read like a wrap from both sides: the line above stopped mid-sentence and the line itself carries on in lowercase. Anything less is dropped. Banners like "Recording stopped" trail interrupted speech too, and a dropped line is recoverable where a corrupted utterance is not.
- A legal but huge paste could hang the upload for a very long time inside the rate limit pacing. Oversized transcripts are now refused up front with a plain message.
- Upload errors rendered behind the add-meeting popup, so a failed upload looked like nothing happened. Errors now show inside the popup.
- Reloading with a saved chat produced a console error and a visible flash. The restore is now clean.
- A vague follow-up question could make the model ask for clarification instead of answering or refusing. It now never asks, it interprets or says it could not find.
- Smaller items: a fake test key renamed so public secret scanners stay quiet, an unused database index made usable, doubly encoded database values stored properly, four small documentation corrections, timestamps bounded, and the New chat button made permanent in the header.

## Accepted and documented

Some things were judged fine for a single user demo and are stated rather than fixed: no login or rate limiting, non-English text can hit the free tier's rate limits early, re-running the seed duplicates meetings, and a transcript telling the model to ignore its rules is handled by the grounding rules and the model rather than a filter. The full list lives in docs/guardrails.md and the README.

## What came out clean

No secrets anywhere in the history. All database access parameterised. Rendering inert. The escaping that stops a transcript forging another speaker's words held under attack. The eval set scores 18 of 18 on finding the right chunks and 18 of 18 on grounded answers. The documentation audit's verdict: every number and behaviour checked matches the code.
