# ADR 019 - Observability

Decision: One JSON line logged per question and per upload. The question line has the time taken, chunks retrieved, citations returned, tokens in and out, whether the answer was truncated, and whether it was scoped to one meeting. The upload line has the time taken, chunk count and meeting id. Errors go to the server log, and the user gets a plain message instead. No logging framework and no third party service.

Reason: I wanted to see what the app is doing without adding anything extra to run it. One line per question and per upload, written as JSON so it's easy to read and easy to search later. Time so I can see if something is slow or stuck. Tokens so I can keep track of cost and usage. Chunks and citations so I can check retrieval is feeding the model enough and it's using what it gets. Truncated so I can see if answers are being cut off. No transcript text and no keys go in the logs. I had pino in the project from the scaffold but never used it, so I took it out.

Update: streaming added two things to the ask line. A delivered flag saying whether anyone was still reading when the answer finished, and a shorter separate line when someone leaves part way through, marked abandoned. An abandoned question is not logged as an error, because we cancelled it ourselves.
