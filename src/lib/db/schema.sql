CREATE EXTENSION IF NOT EXISTS vector;

-- One row per uploaded transcript. held_at, participants and duration come
-- from the transcript itself at ingest; created_at is when it was uploaded.
-- participants is a jsonb array of {name, email} so meetings can be looked
-- up by attendee email as well as name.
CREATE TABLE IF NOT EXISTS meetings (
  id serial PRIMARY KEY,
  title text NOT NULL,
  held_at timestamptz,
  participants jsonb NOT NULL DEFAULT '[]',
  duration_seconds integer,
  source_filename text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per chunk of transcript. Speakers and timestamps live on the chunk
-- so an answer can cite them without extra lookups. The embedding dimension
-- (1024) matches voyage-4-lite's default output.
CREATE TABLE IF NOT EXISTS chunks (
  id serial PRIMARY KEY,
  meeting_id integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  speakers text[] NOT NULL,
  start_seconds integer NOT NULL,
  end_seconds integer NOT NULL,
  content text NOT NULL,
  content_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  embedding vector(1024),
  UNIQUE (meeting_id, chunk_index),
  CHECK (end_seconds >= start_seconds)
);

-- Keyword search index and vector similarity index for hybrid retrieval.
CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin (content_tsv);
CREATE INDEX IF NOT EXISTS chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);

-- Meeting record extracted at ingest: summary, decisions, action items.
-- Nullable summary doubles as the "extraction pending/failed" marker so the
-- upload path never depends on the intelligence layer succeeding.
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS summary text;
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS decisions jsonb NOT NULL DEFAULT '[]';
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS action_items jsonb NOT NULL DEFAULT '[]';
