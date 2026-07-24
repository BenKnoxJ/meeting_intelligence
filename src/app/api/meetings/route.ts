import { NextResponse } from "next/server";
import { db } from "../../../lib/db/client";
import { ingestTranscript } from "../../../lib/ingestion/ingest";
import { MAX_UPLOAD_BYTES } from "../../../lib/limits";
import { TranscriptParseError } from "../../../lib/transcript/parse";

// A multi-hour meeting transcript is well under 1MB of JSON; 5MB is headroom,
// not a target.
export { MAX_UPLOAD_BYTES };

// Checked against the Content-Length header before the body is read, so an
// honest oversized upload is refused up front instead of buffered first.
// The header is advisory though — a client that omits or fakes it gets
// caught by the file size check after parsing instead. The slack covers
// multipart framing around the file itself.
export function declaredOversized(contentLength: string | null): boolean {
  const declared = Number(contentLength);
  return Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES + 64 * 1024;
}

// A jsonb column can come back as a string depending on the driver's type
// handling; one unreadable value degrades to empty, not a failed list.
function parseJsonb(value: unknown): unknown {
  if (typeof value !== "string") return value ?? [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

export async function GET() {
  try {
    const sql = db();
    const rows = await sql`
      select m.id, m.title, m.held_at, m.participants, m.summary, m.decisions, m.action_items,
             count(c.id)::int as chunk_count
      from meetings m left join chunks c on c.meeting_id = m.id
      group by m.id
      order by m.created_at desc`;
    const meetings = rows.map((m) => ({
      ...m,
      participants: parseJsonb(m.participants),
      decisions: parseJsonb(m.decisions),
      action_items: parseJsonb(m.action_items),
    }));
    return NextResponse.json({ meetings });
  } catch (err) {
    console.error("meetings list failed:", err);
    return NextResponse.json(
      { error: "The meetings list could not be loaded. Try again." },
      { status: 502 },
    );
  }
}

export async function POST(req: Request) {
  if (declaredOversized(req.headers.get("content-length"))) {
    return NextResponse.json({ error: "Transcript files are capped at 5MB." }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Attach a transcript file to upload." }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "Transcript files are capped at 5MB." }, { status: 413 });
  }

  try {
    const result = await ingestTranscript(await file.text(), file.name);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    // The parser's messages are written for the person uploading; everything
    // else stays in the server log and never reaches the response.
    if (err instanceof TranscriptParseError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("ingest failed:", err);
    return NextResponse.json(
      { error: "Something went wrong storing that transcript. Try again." },
      { status: 502 },
    );
  }
}
