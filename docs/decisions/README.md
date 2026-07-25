# Decision records

One record per decision, written as I made it. What I decided, then why. Where later work changed something, the record says so at the bottom rather than being rewritten.

| # | Decision | |
|---|---|---|
| [001](./0001-meeting-intelligence-application.md) | Meeting Intelligence | why option 3 |
| [002](./0002-typescript-nextjs-single-repo.md) | TypeScript and Next.js in a single repo | the stack |
| [003](./0003-postgres-pgvector.md) | Postgres with pgvector | one database, not a separate vector store |
| [004](./0004-hybrid-retrieval.md) | Hybrid retrieval | keyword and vector search together |
| [005](./0005-claude-haiku-generation.md) | Claude Haiku 4.5 | picked for refusing rather than guessing |
| [006](./0006-voyage-embeddings.md) | Voyage AI for embeddings | voyage-4-lite |
| [007](./0007-no-orchestration-framework.md) | No orchestration framework | plain code |
| [008](./0008-deployment-approach.md) | Deployment | containerised first |
| [009](./0009-database-schema.md) | Database schema | two tables |
| [010](./0010-transcript-format.md) | Transcript format | one JSON file per meeting |
| [011](./0011-chunking-strategy.md) | Chunking strategy | speaker turns, 1000 characters |
| [012](./0012-embeddings-and-ingestion.md) | Embeddings and ingestion | batched, paced, one transaction |
| [013](./0013-combining-the-two-searches.md) | Combining the two searches | rank fusion, 30 in, 20 out |
| [014](./0014-grounded-answers-with-citations.md) | Grounded answers with citations | the rules and the refusal |
| [015](./0015-the-interface.md) | The interface | one screen |
| [016](./0016-meeting-intelligence-layer.md) | The meeting intelligence layer | records and chat memory |
| [017](./0017-adding-meetings-and-keeping-the-chat.md) | Adding meetings and keeping the chat | three formats in, one shape |
| [018](./0018-measuring-quality.md) | Measuring quality | the 18 question eval set |
| [019](./0019-observability.md) | Observability | one log line per ask and per ingest |
| [020](./0020-prompt-injection.md) | Prompt injection and the trust boundary | escaping and forged speakers |
| [021](./0021-contextual-retrieval.md) | Contextual retrieval | each chunk gets its context back |
| [022](./0022-streaming-the-answer.md) | Streaming the answer | the words arrive as they are written |
| [023](./0023-letting-the-model-think.md) | Letting the model think | reasoning allowed, invention still not |
