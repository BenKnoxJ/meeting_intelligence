# Meeting Intelligence

A conversational assistant for your meetings. Upload speaker-labelled transcripts, then ask about what was discussed, what was decided, and who owns which action item. Every answer comes from the transcripts and cites its sources.

Built for the Newpage Solutions AI FDE assignment. Technical decisions and their trade-offs are recorded as ADRs in [docs/decisions](./docs/decisions).

---

## Run it

```
git clone https://github.com/BenKnoxJ/meeting_intelligence.git
cd meeting_intelligence
./start.sh
```

The script needs Docker Desktop running and nothing else. It sets up `.env` on first run, finds a free port if 3000 is taken on your machine, and prints the address to open when the app is up. You arrive with nine demo meetings already loaded, no API keys needed to look around. Add the two keys to `.env` when you want to ask questions or upload.

Reviewers: the two demo keys come with the submission email, already spend capped, and they expire on 2 August 2026. Paste them into `.env` and you're fully working with nothing to sign up for.

The full walkthrough, including downloading a transcript from Teams and trying the app on your own meeting, is in [docs/getting-started.md](./docs/getting-started.md).

On Windows, run `./start.sh` from Git Bash (installed with Git). If you would rather not run a script, `cp .env.example .env` then `docker compose up -d --build` starts the same app on port 3000, as long as ports 3000 and 5432 are free on your machine.

## Architecture overview

One Next.js app and one Postgres database, both in Docker. No queues, no separate services, no orchestration framework. The pipeline is a straight line of ordinary code.

```mermaid
flowchart TB
    subgraph ingest ["Adding a meeting"]
        direction LR
        U["Upload or paste<br/>JSON, VTT, text"] --> P["Parse and<br/>normalise"]
        P --> C["Chunk<br/>speaker turns"]
        C --> X["Add context<br/>one line per chunk"]
        X --> E["Embed<br/>voyage-4-lite"]
        P --> B["Extract brief<br/>decisions, actions"]
    end

    subgraph store ["Storage"]
        DB[("Postgres + pgvector<br/>chunks, vectors, briefs")]
    end

    subgraph ask ["Asking a question"]
        direction LR
        Q["Question"] --> KS["Keyword search<br/>full text"]
        Q --> VS["Vector search<br/>pgvector"]
        KS --> F["Rank fusion<br/>top 20"]
        VS --> F
        F --> A["Claude Haiku 4.5<br/>cite or refuse"]
        A --> UI["Streamed answer<br/>citation chips"]
    end

    E --> DB
    B --> DB
    DB --> KS
    DB --> VS
```

Three input formats (this repo's JSON, Teams VTT, plain pasted lines) are normalised into one shape at the door, so nothing downstream knows more than one format. A meeting and all its chunks are stored in a single transaction: an ingest fully works or nothing is saved.

## RAG approach and decisions

How each part works and why it was built that way. The alternatives considered for each choice are in the [decision records](./docs/decisions).

### Chunking

I split transcripts into speaker turns and pack them into chunks of about 1000 characters. Each chunk starts with the last thing said in the previous one so nothing gets lost at the boundary, and speaker names go into the chunk text so the model can see who said what. I started at 1000 because that's LangChain's default splitter size. It's tunable, and in production I'd run tests and adjust. For a demo it's enough. [ADR 011](./docs/decisions/0011-chunking-strategy.md)

### Contextual retrieval

In testing we caught the model citing a delivery rate of 99.8 percent. The transcript says 99.7. The chunk with the real number never names the vendor, so neither search could find it and the model filled the gap. The fix is Anthropic's published one: at ingest the model writes one sentence of context per chunk, both searches use it, and citations never show it. The wrong figure is gone and the eval is back to 18 of 18. [ADR 021](./docs/decisions/0021-contextual-retrieval.md)

### Embedding model

voyage-4-lite at 1024 dimensions. Anthropic doesn't offer embeddings but they recommend Voyage as their partner, and with Claude already writing the answers it makes sense to keep it in one ecosystem. I also considered OpenAI's models (the usual default) and local open source ones, but saw no reason to add a second ecosystem for a project this size. The client is about 20 lines of plain fetch, paced under the free tier's limits. [ADR 006](./docs/decisions/0006-voyage-embeddings.md), [ADR 012](./docs/decisions/0012-embeddings-and-ingestion.md)

### LLM selection

Claude Haiku 4.5. I ran a 69 call eval against the candidates (Claude Sonnet, Haiku 3, Amazon Nova) for a similar application, and Haiku refused to make up answers when the context was weak, while Nova fabricated scores on roughly 80 to 90 percent of the near empty calls. The whole promise of this app is cited answers, so refusing beats guessing. The model name sits in config so I can swap it fast if it gets deprecated, a lesson learned in production. [ADR 005](./docs/decisions/0005-claude-haiku-generation.md)

### Vector database

One Postgres database with the pgvector extension, instead of a dedicated vector DB like Pinecone or Qdrant. The data is relational and needs a vector search, and Postgres does both. I've used it before and it saves managing two databases. If this grew into something multi tenant with millions of vectors and a really heavy query load, I'd probably go dedicated, but at this scale I think Postgres is the better choice. [ADR 003](./docs/decisions/0003-postgres-pgvector.md)

### Orchestration framework

None. I built the pipeline as ordinary code because the flow is simple: parse, chunk, embed, store, retrieve, answer. A framework like LangGraph would be overkill here. If the app grew into multi step agent workflows, say agents chasing action items into email or ticketing, that's where one would probably earn its place. [ADR 007](./docs/decisions/0007-no-orchestration-framework.md)

### Retrieval approach

Both searches run at the same time, Postgres full text and pgvector similarity, and each brings back its best 30 chunks, merged by position with reciprocal rank fusion. Vector search matches on meaning, which is great for similarity, but it doesn't do much for names or dates, so the keyword side covers those. Both match on the chunk text plus its context sentence from contextual retrieval above. The top 20 go to the model because Anthropic tested 5, 10 and 20 chunks and 20 answered best, so I used 20. [ADR 004](./docs/decisions/0004-hybrid-retrieval.md), [ADR 013](./docs/decisions/0013-combining-the-two-searches.md)

### Prompt engineering

The chunks retrieval finds go to the model as a numbered list of sources, each labelled with the meeting, the time range and the speakers. Seven rules sit in the system prompt. The main ones: answer from the sources and the meeting notes, put the source number in brackets after each claim, and if the facts aren't there, say so. The model can summarise and weigh things up, it just can't invent. Temperature is at zero so the same question gets pretty much the same answer every time. [ADR 014](./docs/decisions/0014-grounded-answers-with-citations.md), [ADR 023](./docs/decisions/0023-letting-the-model-think.md)

### Context management

Each question goes to the model with the top 20 chunks, the record extracted for each meeting involved (sent as notes, never cited), the last few chat turns, and today's date so time questions work. Memory is what makes follow ups work, it only helps the model understand what a question refers to. Answers still come from the sources, that rule doesn't change. Chat lives in the browser and nothing is remembered between sessions, which keeps a demo away from accounts and privacy questions. [ADR 013](./docs/decisions/0013-combining-the-two-searches.md), [ADR 016](./docs/decisions/0016-meeting-intelligence-layer.md), [ADR 023](./docs/decisions/0023-letting-the-model-think.md)

### Guardrails

Transcript text comes from whoever uploaded the file, so none of it is trusted. Everything from a user is escaped before it reaches the prompt, and every kind of line break is stripped from speaker names and text at parse, because a line break inside a name would read like somebody else talking. The security review on PR 4 found that one and it became a test. The eval includes questions where the right answer is refusing. Errors go to the server log and the user gets a plain message instead. The full list, including the limits I accepted on purpose, is in [docs/guardrails.md](./docs/guardrails.md). [ADR 020](./docs/decisions/0020-prompt-injection.md)

### Quality controls

An eval set of 18 questions with known right answers runs with `npm run eval` against the live pipeline, and three of them have no answer in the data, where the right behaviour is refusing. I wrote the demo data, so the ground truth is exact and string matching is enough to score against. A judge model would cost more and be less predictable at this scale. This eval is what caught the 99.8 percent defect that led to contextual retrieval. Current score is 18 out of 18 on both retrieval and grounding. [ADR 018](./docs/decisions/0018-measuring-quality.md)

### Observability

One JSON line per question and per upload. I wanted to see what the app is doing without adding anything extra to run it: time so I can spot something slow or stuck, tokens for cost, chunks and citations to check retrieval is feeding the model enough and it's using what it gets, and a delivered or abandoned flag so I know if anyone was still reading when the answer finished. No transcript text and no keys go in the logs. I had pino in the project from the scaffold and never used it, so I took it out. [ADR 019](./docs/decisions/0019-observability.md)

## Key technical decisions

Every decision has its own record, written at the time I made it: [the full index](./docs/decisions/README.md). The ones I'd stand behind hardest:

- Picking the model on refusal behaviour from my own 69 call eval ([005](./docs/decisions/0005-claude-haiku-generation.md))
- One Postgres database for the relational data and the vectors ([003](./docs/decisions/0003-postgres-pgvector.md))
- Building contextual retrieval because we caught a real failure, and measuring that the fix worked ([021](./docs/decisions/0021-contextual-retrieval.md))
- Citations only ever quote what was said in the meeting ([021](./docs/decisions/0021-contextual-retrieval.md))
- Letting the model think without letting it make things up ([023](./docs/decisions/0023-letting-the-model-think.md))

## Engineering standards

Followed: TypeScript everywhere with typecheck and lint in CI, and 181 tests on every push, including the hostile input paths and the injection defences. The schema migration runs on every container boot, so it has to be idempotent, and all database access is parameterised. Errors reach users as plain messages and reach the logs with the detail. Every PR went through a code review and a security review before I merged it, and the reviews are in the PR history.

Skipped, on purpose: no authentication or rate limiting, it's a single user demo and they're the first things production would add. No component tests for the two UI panels, the logic underneath carries the coverage. No CD pipeline, deployment is compose up. And the seed isn't idempotent, run it twice and you get the meetings twice. I wrote that one down instead of fixing it.

## Productionising: the path to AWS

The trade off I made for this build: show a working RAG system end to end, with real data normalisation and a real use case, and leave out the production services that make a SaaS app multi tenant and ready for customers. So there's a lot deliberately missing, and this is what I'd add.

The basics first: proper authentication, proper error logging, and hosting. On AWS the shape stays the same and the pieces move to managed versions. The container goes to ECS behind a load balancer and Postgres goes to RDS, which supports pgvector natively. Secrets move to Secrets Manager and the JSON logs land in CloudWatch as they are. For scale, ingest moves off the request path onto a queue so big uploads don't hold connections open, and rate limiting per user protects the model spend. At millions of vectors I'd revisit ADR 003 and move to a dedicated vector store.

Then the product side. Meetings should arrive on their own instead of by upload: a Teams integration through the Microsoft Graph API to pull meetings in automatically, a Fireflies bot, or our own download and transcribe engine in AWS on a Whisper model or similar. That last one is also the voice to text path.

## How I used AI tools

Claude Code was the coding tool. The planning, the brain and the orchestration came from me: every step had a stop point where I reviewed what was proposed, made the call, and wrote the decision record before we built on top of it. Repeatable and maintainable comes from decisions before code: the ADRs and the eval mean the reasoning and the quality bar survive me.

I run my own review agents and I trust them to hold the quality bar. Critic does the code review, it reads the full diff against a checklist of correctness, test coverage and consistency with the rest of the codebase. Sentinel does the security review after it, with a fixed coverage list it has to complete every time: the OWASP surfaces, secrets, dependencies and trust boundaries. Nothing merges until both pass, and I merge personally.

They've proved their worth. Critic caught a race in the delete control where deleting one meeting could delete another, and blocked a made up figure from being written into the eval's accepted answers. Sentinel found that a line break inside a speaker name could fake another person's turn, which became a defence and a test, and it refused to run a review out of order because the process says code review comes first.

I also ran more than one model across this. Day to day work ran on Opus 4.8 and Opus 5, and I ran Fable 5 audits over the top to pick up anything we missed. One of those audits is what traced the 99.8 percent citation back to a retrieval miss, which became contextual retrieval.

My do's and don'ts. Do: make it prove claims against the code, give it stop points, keep a human on every merge and every decision record. Don't: accept green tests as proof (a review caught tests passing while silently running the wrong path), let it touch eval ground truth unreviewed, or trust its summary of what it did over the diff.

## What I'd do differently with more time

- Voice to text, the assignment's optional bonus. It needs diarization to get speaker attributed transcripts, which means a second vendor, and I kept the vendor count at two on purpose. I've run a Whisper and diarization pipeline in production before, so I know the shape of the work.
- A reranker on top of retrieval, the natural next step after contextual retrieval.
- Duplicate detection on ingest, and an idempotent seed.
- Streaming the brief extraction so uploads feel faster.
- A component test harness for the two UI panels.
- The eval checks the right meeting came back. The next step is checking the exact fact the answer rests on came back too, and that gap is written down in [ADR 018](./docs/decisions/0018-measuring-quality.md).

## Screenshots and demo

The full tour with screenshots is in [docs/demo-guide.md](./docs/demo-guide.md), a walkthrough of every feature in the order you'd use them.
