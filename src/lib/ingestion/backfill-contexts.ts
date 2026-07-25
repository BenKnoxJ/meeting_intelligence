import { readFileSync } from "node:fs";
import { db } from "../db/client";
import { contextualiseChunks } from "../llm/contextualise";
import { embedTexts } from "../llm/embeddings";
import { chunkTranscript } from "../transcript/chunk";
import { parseTranscript } from "../transcript/parse";

// Repairs chunks whose context is missing, usually because the API was
// overloaded partway through an ingest. Chunking is deterministic, so the
// file's chunks line up with the stored rows by chunk index. Matches by
// title, which is unique across the seeded set, same as the record backfill.
export async function backfillContexts(files: string[]): Promise<boolean> {
  const sql = db();
  let allOk = true;
  for (const file of files) {
    try {
      const parsed = parseTranscript(readFileSync(file, "utf8"));
      const chunks = chunkTranscript(parsed);
      const missing = await sql`
        select c.id, c.chunk_index
        from chunks c join meetings m on m.id = c.meeting_id
        where m.title = ${parsed.title} and c.context is null
        order by c.chunk_index`;
      if (missing.length === 0) {
        console.log(`${parsed.title}: nothing to repair`);
        continue;
      }

      const targets = missing.map((row) => chunks[row.chunk_index as number]);
      const contexts = await contextualiseChunks(parsed, targets);
      const repaired = missing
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
      const failed = missing.length - repaired.length;
      if (failed > 0) allOk = false;
      console.log(
        `${parsed.title}: repaired ${repaired.length} of ${missing.length} missing contexts${failed ? `, ${failed} still failing` : ""}`,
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
