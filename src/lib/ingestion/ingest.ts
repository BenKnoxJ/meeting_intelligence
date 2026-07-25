import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { db } from "../db/client";
import { contextualiseChunks } from "../llm/contextualise";
import { embedTexts } from "../llm/embeddings";
import { extractMeetingRecord, type MeetingRecord } from "../llm/extract";
import { chunkTranscript } from "../transcript/chunk";
import { parseTranscript, TranscriptParseError } from "../transcript/parse";

export interface IngestResult {
  meetingId: number;
  title: string;
  chunkCount: number;
}

// Parse, chunk and embed happen before the transaction opens, so the
// transaction only holds the writes and stays short. Either the meeting and
// all its chunks land together, or nothing is stored at all.
export async function ingestTranscript(
  raw: string,
  sourceFilename: string | null = null,
  deps: {
    embed?: typeof embedTexts;
    sql?: ReturnType<typeof db>;
    extract?: typeof extractMeetingRecord;
    contextualise?: typeof contextualiseChunks;
  } = {},
): Promise<IngestResult> {
  const embed = deps.embed ?? embedTexts;
  const extract = deps.extract ?? extractMeetingRecord;
  const contextualise = deps.contextualise ?? contextualiseChunks;
  const sql = deps.sql ?? db();

  const parsed = parseTranscript(raw);
  const chunks = chunkTranscript(parsed);
  // A transcript this big would sit inside the free tier's pacing for a very
  // long time; refuse it plainly instead of hanging the upload.
  const estimatedTokens = chunks.reduce((sum, c) => sum + Math.ceil(c.content.length / 4), 0);
  if (estimatedTokens > 60_000) {
    throw new TranscriptParseError([
      "this transcript is too large to ingest in one go (over roughly 45,000 words). Split it into parts",
    ]);
  }
  // Extraction runs alongside everything else; a failed extraction never
  // blocks the upload, the meeting just carries an empty record.
  const recordPromise = extract(parsed).catch((err): MeetingRecord | null => {
    console.error("extraction failed:", err instanceof Error ? err.message : err);
    return null;
  });

  // Context comes before embedding because the context is part of what gets
  // embedded (ADR 021). What gets quoted to the user is still the chunk
  // text alone.
  const contexts = await contextualise(parsed, chunks);
  const vectors = await embed(
    chunks.map((c, i) => (contexts[i] ? `${contexts[i]}\n\n${c.content}` : c.content)),
    "document",
  );
  const record = await recordPromise;

  const meetingId = await sql.begin(async (tx) => {
    // postgres.js maps JS arrays to Postgres arrays, so jsonb and vector
    // columns get explicit serialization plus a cast instead.
    const [meeting] = await tx`
      insert into meetings (title, held_at, participants, duration_seconds, source_filename,
                            summary, decisions, action_items)
      values (${parsed.title}, ${parsed.heldAt}, ${JSON.stringify(parsed.participants)}::text::jsonb,
              ${parsed.durationSeconds}, ${sourceFilename}, ${record?.summary ?? null},
              ${JSON.stringify(record?.decisions ?? [])}::text::jsonb,
              ${JSON.stringify(record?.actionItems ?? [])}::text::jsonb)
      returning id
    `;
    for (const [i, chunk] of chunks.entries()) {
      await tx`
        insert into chunks (meeting_id, chunk_index, speakers, start_seconds, end_seconds, content, context, embedding)
        values (${meeting.id}, ${chunk.chunkIndex}, ${chunk.speakers}, ${chunk.startSeconds},
                ${chunk.endSeconds}, ${chunk.content}, ${contexts[i]}, ${`[${vectors[i].join(",")}]`}::vector)
      `;
    }
    return meeting.id as number;
  });

  return { meetingId, title: parsed.title, chunkCount: chunks.length };
}

// CLI: npm run ingest <file...> / npm run seed. Doubles as the demo seeding
// tool and the eval harness's way of loading fixtures.
if (process.argv[1]?.endsWith("ingest.ts")) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("usage: npm run ingest <transcript.json> [more files...]");
    process.exit(1);
  }
  (async () => {
    for (const [done, file] of files.entries()) {
      try {
        const result = await ingestTranscript(readFileSync(file, "utf8"), basename(file));
        console.log(
          `ingested "${result.title}" (meeting ${result.meetingId}, ${result.chunkCount} chunks) from ${file}`,
        );
      } catch (err) {
        console.error(`failed on ${file}: ${err instanceof Error ? err.message : err}`);
        if (done > 0) console.error(`note: the ${done} file(s) before it are already ingested`);
        process.exit(1);
      }
    }
    process.exit(0);
  })();
}
