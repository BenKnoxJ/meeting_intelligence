import { NextResponse } from "next/server";
import { db } from "../../../../lib/db/client";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id < 1) {
    return NextResponse.json(
      { error: "The meeting id must be a positive whole number." },
      { status: 400 },
    );
  }

  try {
    const sql = db();
    // Chunks cascade via the meetings→chunks FK; no manual chunk cleanup needed.
    const rows = await sql`delete from meetings where id = ${id} returning id`;
    if (rows.length === 0) {
      return NextResponse.json({ error: "No meeting was found with that id." }, { status: 404 });
    }
    return NextResponse.json({ deleted: id });
  } catch (err) {
    console.error("meeting delete failed:", err);
    return NextResponse.json(
      { error: "The meeting could not be deleted. Try again." },
      { status: 502 },
    );
  }
}
