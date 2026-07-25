# Architecture

One Next.js app and one Postgres database, both run by Docker Compose. No queues, no separate services, no framework in the pipeline. This document is the map; the reasoning for each choice lives in the [decision records](./decisions).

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

## Adding a meeting

A transcript arrives by upload or paste: this app's JSON, a Teams VTT export, or plain "Name: text" lines. Everything is normalised into one shape at the door, so nothing downstream knows more than one format. The whole meeting saves in one transaction, so a meeting fully lands or nothing does.

```mermaid
flowchart LR
    A["parse.ts<br/>normalise.ts"] --> B["chunk.ts<br/>~1000 chars, 1 turn overlap"]
    B --> C["contextualise.ts<br/>1 sentence per chunk"]
    C --> D["embeddings.ts<br/>1024 dims"]
    A --> E["extract.ts<br/>the meeting record"]
    D --> F["ingest.ts<br/>one transaction"]
    E --> F
```

All of these live in `src/lib`: the transcript steps in `transcript/`, the model steps in `llm/`, and the save in `ingestion/ingest.ts`. The context step gives each fragment a sentence saying where it sits in its meeting, written with the whole transcript in view as a cached prompt, so a chunk can be found by a question that never uses its words ([ADR 021](./decisions/0021-contextual-retrieval.md)).

## Asking a question

```mermaid
flowchart LR
    Q["Question"] --> S["search.ts<br/>keyword + vector, RRF"]
    S --> N["records.ts<br/>meeting notes"]
    N --> AN["answer.ts<br/>Claude Haiku 4.5"]
    AN --> R["Streamed answer<br/>with citations"]
```

`src/lib/retrieval/search.ts` runs keyword search (Postgres full text) and vector search (pgvector) at the same time, each brings back its best 30 chunks, merged by position with reciprocal rank fusion. The top 20 go to Claude Haiku 4.5 in `src/lib/llm/answer.ts` as numbered sources, with the meeting records as notes and the last few chat turns for context. The answer streams back with citations mapped to meeting, time and speakers, and the model refuses when the facts are not in the sources.

## Data model

```mermaid
erDiagram
    meetings ||--o{ chunks : has
    meetings {
        int id PK
        text title
        timestamptz held_at
        jsonb participants
        text summary
        jsonb decisions
        jsonb action_items
    }
    chunks {
        int id PK
        int meeting_id FK
        int chunk_index
        text_array speakers
        int start_seconds
        int end_seconds
        text content
        text context
        tsvector content_tsv
        vector embedding
    }
```

Two tables. meetings holds the transcript metadata, the participants and the record extracted at upload. chunks holds the spoken text, its context sentence, a keyword index generated over both, and the embedding. Deleting a meeting cascades to its chunks. The schema is `src/lib/db/schema.sql`, applied on every container boot, which is why every change to it has to be idempotent.

## Boundaries worth knowing

- Nothing from a user is trusted: everything is escaped before it reaches a prompt, and line breaks are stripped from names and text at parse ([ADR 020](./decisions/0020-prompt-injection.md))
- Chat lives in the browser. The server stores meetings and chunks, nothing else ([ADR 016](./decisions/0016-meeting-intelligence-layer.md))
- One JSON log line per question and per upload, on stdout ([ADR 019](./decisions/0019-observability.md))
