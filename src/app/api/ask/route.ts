import { NextResponse } from "next/server";
import { answerQuestion } from "../../../lib/llm/answer";
import { MAX_QUESTION_CHARS } from "../../../lib/limits";

export { MAX_QUESTION_CHARS };

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { question?: unknown; meetingId?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (!question) {
    return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  }
  if (question.length > MAX_QUESTION_CHARS) {
    return NextResponse.json({ error: "Questions are capped at 1000 characters." }, { status: 400 });
  }
  // A wrong-typed filter is refused rather than silently widened to all
  // meetings — the wrong failure mode for a scope filter.
  const rawMeetingId = body?.meetingId;
  if (rawMeetingId !== undefined && (!Number.isInteger(rawMeetingId) || (rawMeetingId as number) < 1)) {
    return NextResponse.json(
      { error: "The meeting filter must be a positive whole number." },
      { status: 400 },
    );
  }
  const meetingId = rawMeetingId as number | undefined;

  try {
    return NextResponse.json(await answerQuestion(question, { meetingId }));
  } catch (err) {
    // Model/API errors can carry request details; they go to the server log
    // only, never into the response body.
    console.error("answer failed:", err);
    return NextResponse.json(
      { error: "The answer service had a problem. Try again." },
      { status: 502 },
    );
  }
}
