import { readFileSync } from "node:fs";
import { db } from "../db/client";
import { extractMeetingRecord } from "../llm/extract";
import { parseTranscript } from "../transcript/parse";

// Extracts records for meetings that were ingested before the intelligence
// layer existed. Matches by title, which is unique across the seeded set.
export async function backfillRecords(files: string[]): Promise<void> {
  const sql = db();
  for (const file of files) {
    const parsed = parseTranscript(readFileSync(file, "utf8"));
    const record = await extractMeetingRecord(parsed);
    const updated = await sql`
      update meetings
      set summary = ${record.summary},
          decisions = ${JSON.stringify(record.decisions)}::jsonb,
          action_items = ${JSON.stringify(record.actionItems)}::jsonb
      where title = ${parsed.title}`;
    console.log(
      `${parsed.title}: ${record.decisions.length} decisions, ${record.actionItems.length} action items (${updated.count} row)`,
    );
  }
}

if (process.argv[1]?.endsWith("backfill.ts")) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("usage: npm run backfill <transcript.json...>");
    process.exit(1);
  }
  backfillRecords(files)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
