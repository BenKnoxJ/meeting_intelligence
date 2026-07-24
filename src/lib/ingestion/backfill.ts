import { readFileSync } from "node:fs";
import { db } from "../db/client";
import { extractMeetingRecord } from "../llm/extract";
import { parseTranscript } from "../transcript/parse";

// Extracts records for meetings that were ingested before the intelligence
// layer existed. Matches by title, which is unique across the seeded set.
export async function backfillRecords(files: string[]): Promise<boolean> {
  const sql = db();
  let allOk = true;
  for (const file of files) {
    // One bad file loses its own record, not the rest of the batch — the
    // same tolerance the ingest path gives extraction.
    try {
      const parsed = parseTranscript(readFileSync(file, "utf8"));
      const record = await extractMeetingRecord(parsed);
      const updated = await sql`
        update meetings
        set summary = ${record.summary},
            decisions = ${JSON.stringify(record.decisions)}::text::jsonb,
            action_items = ${JSON.stringify(record.actionItems)}::text::jsonb
        where title = ${parsed.title}`;
      if (updated.count === 0) allOk = false;
      console.log(
        `${parsed.title}: ${record.decisions.length} decisions, ${record.actionItems.length} action items (${updated.count} row${updated.count === 0 ? " — no matching meeting" : ""})`,
      );
    } catch (err) {
      allOk = false;
      console.error(`failed on ${file}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return allOk;
}

if (process.argv[1]?.endsWith("backfill.ts")) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("usage: npm run backfill <transcript.json...>");
    process.exit(1);
  }
  backfillRecords(files)
    .then((allOk) => process.exit(allOk ? 0 : 1))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
