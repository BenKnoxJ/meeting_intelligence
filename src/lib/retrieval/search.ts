import { db } from "../db/client";
import { embedTexts } from "../llm/embeddings";

// Rank-based fusion with the constant from the original RRF paper (Cormack,
// Clarke & Büttcher 2009), which is also what hybrid search ships with in
// Elasticsearch and friends. The two arms score on different scales, so
// merging by rank position avoids inventing weights.
export const RRF_K = 60;
// Each arm returns more than the final cut so the fusion has depth to work
// with; the exact depth is not sensitive.
export const ARM_LIMIT = 30;
// Anthropic's contextual-retrieval research tested passing 5, 10 and 20
// chunks to Claude; 20 performed best, so 20 goes to the model.
export const FINAL_LIMIT = 20;

export interface RetrievedChunk {
  chunkId: number;
  meetingId: number;
  meetingTitle: string;
  heldAt: string | null;
  chunkIndex: number;
  speakers: string[];
  startSeconds: number;
  endSeconds: number;
  content: string;
  score: number;
}

interface Row {
  id: number;
  meeting_id: number;
  title: string;
  held_at: string | null;
  chunk_index: number;
  speakers: string[];
  start_seconds: number;
  end_seconds: number;
  content: string;
}

export async function searchChunks(
  question: string,
  opts: { meetingId?: number } = {},
  deps: { embed?: typeof embedTexts; sql?: ReturnType<typeof db> } = {},
): Promise<RetrievedChunk[]> {
  const embed = deps.embed ?? embedTexts;
  const sql = deps.sql ?? db();

  const q = question.trim();
  if (!q) throw new Error("question must not be empty");

  const [vector] = await embed([q], "query");
  const vec = `[${vector.join(",")}]`;
  const meetingId = opts.meetingId ?? null;

  // Both arms run concurrently. The unscoped vector query has no where
  // clause at all so the vector index stays usable; the scoped shape reads
  // one meeting's chunks exactly.
  const [vectorRows, keywordRows] = (await Promise.all([
    meetingId === null
      ? sql`
      select c.id, c.meeting_id, m.title, m.held_at, c.chunk_index, c.speakers,
             c.start_seconds, c.end_seconds, c.content
      from chunks c join meetings m on m.id = c.meeting_id
      order by c.embedding <=> ${vec}::vector
      limit ${ARM_LIMIT}`
      : sql`
      select c.id, c.meeting_id, m.title, m.held_at, c.chunk_index, c.speakers,
             c.start_seconds, c.end_seconds, c.content
      from chunks c join meetings m on m.id = c.meeting_id
      where c.meeting_id = ${meetingId}
      order by c.embedding <=> ${vec}::vector
      limit ${ARM_LIMIT}`,
    sql`
      select c.id, c.meeting_id, m.title, m.held_at, c.chunk_index, c.speakers,
             c.start_seconds, c.end_seconds, c.content
      from chunks c join meetings m on m.id = c.meeting_id
      where c.content_tsv @@ websearch_to_tsquery('english', ${q})
        and (${meetingId}::int is null or c.meeting_id = ${meetingId})
      order by ts_rank(c.content_tsv, websearch_to_tsquery('english', ${q})) desc
      limit ${ARM_LIMIT}`,
  ])) as unknown as [Row[], Row[]];

  // Reciprocal rank fusion: each chunk scores 1/(k + rank) per arm that
  // found it, so chunks high in both lists float to the top.
  const fused = new Map<number, { row: Row; score: number }>();
  for (const rows of [vectorRows, keywordRows]) {
    rows.forEach((row, i) => {
      const entry = fused.get(row.id) ?? { row, score: 0 };
      entry.score += 1 / (RRF_K + i + 1);
      fused.set(row.id, entry);
    });
  }

  return [...fused.values()]
    .sort((a, b) => b.score - a.score || a.row.id - b.row.id)
    .slice(0, FINAL_LIMIT)
    .map(({ row, score }) => ({
      chunkId: row.id,
      meetingId: row.meeting_id,
      meetingTitle: row.title,
      heldAt: row.held_at == null ? null : new Date(row.held_at as string | Date).toISOString(),
      chunkIndex: row.chunk_index,
      speakers: row.speakers,
      startSeconds: row.start_seconds,
      endSeconds: row.end_seconds,
      content: row.content,
      score,
    }));
}
