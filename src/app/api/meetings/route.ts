import { NextResponse } from "next/server";
import { db } from "../../../lib/db/client";
import { ingestTranscript } from "../../../lib/ingestion/ingest";
import { MAX_UPLOAD_BYTES } from "../../../lib/limits";
import { NormaliseError, normaliseTranscript } from "../../../lib/transcript/normalise";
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
  const pasted = form?.get("content");
  if (!(file instanceof File) && typeof pasted !== "string") {
    return NextResponse.json({ error: "Attach a transcript file or paste one in." }, { status: 400 });
  }
  if (file instanceof File && file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "Transcript files are capped at 5MB." }, { status: 413 });
  }
  if (typeof pasted === "string" && Buffer.byteLength(pasted, "utf8") > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "Pasted transcripts are capped at 5MB." }, { status: 413 });
  }

  const text = file instanceof File ? await file.text() : (pasted as string);
  const filename = file instanceof File ? file.name : "pasted-transcript";
  const titleField = form?.get("title");
  // A VTT or plain-text transcript needs a title; a file's name is a fair
  // default, a pasted one must say.
  const title =
    typeof titleField === "string" && titleField.trim()
      ? titleField
      : file instanceof File
        ? file.name.replace(/\.[^.]+$/, "")
        : undefined;
  const heldAtField = form?.get("held_at");
  const heldAt = typeof heldAtField === "string" && heldAtField ? heldAtField : undefined;
  if (heldAt !== undefined && Number.isNaN(Date.parse(heldAt))) {
    return NextResponse.json({ error: "The meeting date could not be read." }, { status: 400 });
  }

  try {
    const started = Date.now();
    const raw = normaliseTranscript(text, { title, heldAt });
    const result = await ingestTranscript(raw, filename);
    console.log(
      JSON.stringify({ at: "ingest", ms: Date.now() - started, chunks: result.chunkCount, meeting: result.meetingId }),
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    // The parser's messages are written for the person uploading; everything
    // else stays in the server log and never reaches the response.
    if (err instanceof TranscriptParseError || err instanceof NormaliseError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("ingest failed:", err);
    return NextResponse.json(
      { error: "Something went wrong storing that transcript. Try again." },
      { status: 502 },
    );
  }
}
