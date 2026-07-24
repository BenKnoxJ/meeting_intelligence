import { NextResponse } from "next/server";
import { answerQuestion } from "../../../lib/llm/answer";
import { MAX_QUESTION_CHARS } from "../../../lib/limits";

export { MAX_QUESTION_CHARS };

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    question?: unknown;
    meetingId?: unknown;
    history?: unknown;
  } | null;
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

  // Recent turns for follow-up questions: bounded in count and size so the
  // client cannot stuff the prompt.
  const rawHistory = body?.history;
  let history: Array<{ question: string; answer: string }> | undefined;
  if (rawHistory !== undefined) {
    const valid =
      Array.isArray(rawHistory) &&
      rawHistory.length <= 6 &&
      rawHistory.every(
        (t) =>
          t &&
          typeof (t as { question?: unknown }).question === "string" &&
          typeof (t as { answer?: unknown }).answer === "string" &&
          ((t as { question: string }).question.length <= 2000) &&
          ((t as { answer: string }).answer.length <= 6000),
      );
    if (!valid) {
      return NextResponse.json({ error: "The conversation history was not readable." }, { status: 400 });
    }
    history = rawHistory as Array<{ question: string; answer: string }>;
  }

  try {
    const started = Date.now();
    const result = await answerQuestion(question, { meetingId, history });
    console.log(
      JSON.stringify({
        at: "ask",
        ms: Date.now() - started,
        chunks: result.retrieved.length,
        citations: result.citations.length,
        tokens_in: result.usage.inputTokens,
        tokens_out: result.usage.outputTokens,
        truncated: result.truncated,
        scoped: meetingId !== undefined,
      }),
    );
    return NextResponse.json(result);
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
