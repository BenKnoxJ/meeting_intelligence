import { readFileSync } from "node:fs";
import { db } from "../db/client";
import { contextualiseChunks } from "../llm/contextualise";
import { embedTexts } from "../llm/embeddings";
import { chunkTranscript } from "../transcript/chunk";
import { parseTranscript } from "../transcript/parse";

// Repairs chunks whose context is missing, usually because the API was
// overloaded partway through an ingest. Chunking is deterministic, so the
// file's chunks line up with the stored rows by chunk index. Titles are not
// unique, so a title matching more than one meeting is refused outright, and
// every row is checked against the freshly chunked text before anything is
// written. A mismatch is skipped and reported, never repaired blind, which
// also catches rows written by an older version of the chunker.
export async function backfillContexts(files: string[]): Promise<boolean> {
  const sql = db();
  let allOk = true;
  for (const file of files) {
    try {
      const parsed = parseTranscript(readFileSync(file, "utf8"));
      const chunks = chunkTranscript(parsed);
      const matches = await sql`
        select id from meetings where title = ${parsed.title}`;
      if (matches.length > 1) {
        allOk = false;
        console.error(
          `${parsed.title}: ${matches.length} meetings share this title, refusing to repair any of them`,
        );
        continue;
      }
      if (matches.length === 0) {
        allOk = false;
        console.error(`${parsed.title}: no matching meeting`);
        continue;
      }

      const missing = await sql`
        select id, chunk_index, content
        from chunks
        where meeting_id = ${matches[0].id} and context is null
        order by chunk_index`;
      if (missing.length === 0) {
        console.log(`${parsed.title}: nothing to repair`);
        continue;
      }

      // Only rows whose stored text matches the freshly chunked text are
      // repaired. Anything else means the file and the database disagree.
      const aligned = missing.filter(
        (row) => chunks[row.chunk_index as number]?.content === row.content,
      );
      const skipped = missing.length - aligned.length;
      if (skipped > 0) {
        allOk = false;
        console.error(
          `${parsed.title}: ${skipped} row${skipped === 1 ? "" : "s"} did not match the file's chunks and were left alone`,
        );
      }
      if (aligned.length === 0) continue;

      const targets = aligned.map((row) => chunks[row.chunk_index as number]);
      const contexts = await contextualiseChunks(parsed, targets);
      const repaired = aligned
        .map((row, i) => ({ row, chunk: targets[i], context: contexts[i] }))
        .filter((r) => r.context !== null);

      // The context is part of what gets embedded, so a repaired chunk gets
      // its vector rebuilt too. The keyword index rebuilds itself.
      const vectors = await embedTexts(
        repaired.map((r) => `${r.context}\n\n${r.chunk.content}`),
        "document",
      );
      for (const [i, r] of repaired.entries()) {
        await sql`
          update chunks
          set context = ${r.context}, embedding = ${`[${vectors[i].join(",")}]`}::vector
          where id = ${r.row.id}`;
      }
      const failed = aligned.length - repaired.length;
      if (failed > 0) allOk = false;
      console.log(
        `${parsed.title}: repaired ${repaired.length} of ${aligned.length} missing contexts${failed ? `, ${failed} still failing` : ""}`,
      );
    } catch (err) {
      allOk = false;
      console.error(`failed on ${file}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return allOk;
}

if (process.argv[1]?.endsWith("backfill-contexts.ts")) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("usage: npm run backfill:contexts <transcript.json...>");
    process.exit(1);
  }
  backfillContexts(files)
    .then((allOk) => process.exit(allOk ? 0 : 1))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
