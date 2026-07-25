import { NextResponse } from "next/server";
import { streamAnswer } from "../../../lib/llm/answer";
import { MAX_QUESTION_CHARS } from "../../../lib/limits";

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
  // meetings, the wrong failure mode for a scope filter.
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

  // One JSON object per line: {"t":"text","v":"..."} many times, then one
  // {"t":"done",...} or {"t":"error",...}. Everything above this point can
  // still fail with a real status code; once the first byte is written the
  // status is fixed, so a failure mid-answer has to travel as a line.
  const started = Date.now();
  const encoder = new TextEncoder();
  // A reader that goes away mid-answer (navigation, a closed tab, a dropped
  // connection) closes the stream underneath us. Writing to it after that
  // throws, so every write is guarded and the first failure stops the rest.
  let open = true;
  // Cancelling aborts the model call, so an abandoned question stops
  // costing tokens rather than generating an answer nobody will read.
  const aborter = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const line = (obj: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
        } catch {
          // cancel() is the usual way this is noticed; the catch is the
          // backstop for a close we were not told about.
          open = false;
        }
      };
      try {
        for await (const event of streamAnswer(question, {
          meetingId,
          history,
          signal: aborter.signal,
        })) {
          if (event.type === "text") {
            line({ t: "text", v: event.text });
            continue;
          }
          const result = event.answer;
          line({ t: "done", ...result });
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
              streamed: true,
              // The work happened and was paid for either way; this says
              // whether anyone was still there to read it.
              delivered: open,
            }),
          );
        }
      } catch (err) {
        if (aborter.signal.aborted) {
          // We cancelled this ourselves because the reader left. Worth
          // counting, but it is not a failure and should not read as one.
          console.log(
            JSON.stringify({
              at: "ask",
              ms: Date.now() - started,
              scoped: meetingId !== undefined,
              streamed: true,
              abandoned: true,
            }),
          );
        } else {
          // Always logged: a failure is still a failure when nobody is
          // listening, and silence here would hide it. Model/API errors can
          // carry request details, so they go to the server log only, never
          // into the response body.
          console.error("answer failed:", err);
          line({ t: "error", message: "The answer service had a problem. Try again." });
        }
      } finally {
        if (open) {
          try {
            controller.close();
          } catch {
            // already closed by the reader going away
          }
        }
      }
    },
    cancel() {
      open = false;
      aborter.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      // Proxies that buffer would defeat the point of streaming at all.
      "x-accel-buffering": "no",
    },
  });
}
