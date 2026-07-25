import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { MAX_QUESTION_CHARS } from "../../../lib/limits";

// Each test installs its own fake via the holder; hooks never touch a
// mock object directly (touching one in beforeEach trips a vitest 4 bug
// that re-reports handled rejections as test failures).
const holder: { streamAnswer?: (...args: unknown[]) => AsyncGenerator<unknown> } = {};
vi.mock("../../../lib/llm/answer", () => ({
  streamAnswer: (...args: unknown[]) => holder.streamAnswer!(...args),
}));

// The route answers with one JSON object per line, so tests read the whole
// body and split it rather than calling res.json().
async function lines(res: Response) {
  const body = await res.text();
  return body
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

// A stand-in for streamAnswer: a couple of text events, then the result.
function streamOf(answer: typeof anAnswer, text = ["The dash", "board. [1]"]) {
  return async function* () {
    for (const t of text) yield { type: "text", text: t };
    yield { type: "done", answer };
  };
}

function ask(body: unknown) {
  return new Request("http://test/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const anAnswer = {
  answer: "The dashboard. [1]",
  citations: [{ source: 1 }],
  retrieved: [],
  usage: { inputTokens: 10, outputTokens: 5 },
  truncated: false,
};

beforeEach(() => {
  delete holder.streamAnswer;
});

describe("POST /api/ask", () => {
  it("never serializes a raw model error into the response", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    // The stream has already started, so the failure travels as a line
    // rather than a status code. The message must still be generic.
    holder.streamAnswer = async function* () {
      yield { type: "text", text: "partial" };
      throw new Error("401 invalid x-api-key: FAKE-KEY-FOR-LEAK-TEST");
    };
    const res = await POST(ask({ question: "q" }));
    const events = await lines(res);
    const failure = events.at(-1)!;
    expect(failure.t).toBe("error");
    const text = JSON.stringify(events);
    expect(text).not.toContain("sk-ant");
    expect(text).not.toContain("x-api-key");
    expect(text).not.toContain("401");
    quiet.mockRestore();
  });

  it("answers a question and passes the meeting filter through", async () => {
    const seen: unknown[][] = [];
    holder.streamAnswer = (...args) => (seen.push(args), streamOf(anAnswer)());
    const res = await POST(ask({ question: "what was decided?", meetingId: 3 }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");

    const events = await lines(res);
    expect(events.slice(0, -1)).toEqual([
      { t: "text", v: "The dash" },
      { t: "text", v: "board. [1]" },
    ]);
    expect(events.at(-1)).toEqual({ t: "done", ...anAnswer });
    expect(seen).toEqual([
      ["what was decided?", { meetingId: 3, history: undefined, signal: expect.any(AbortSignal) }],
    ]);
  });

  it("asks across all meetings when no filter is given", async () => {
    const seen: unknown[][] = [];
    holder.streamAnswer = (...args) => (seen.push(args), streamOf(anAnswer)());
    await lines(await POST(ask({ question: "q" })));
    expect(seen).toEqual([
      ["q", { meetingId: undefined, history: undefined, signal: expect.any(AbortSignal) }],
    ]);
  });

  it("rejects a blank question", async () => {
    const res = await POST(ask({ question: "   " }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/question/i);
  });

  it("rejects a question over the length cap", async () => {
    const res = await POST(ask({ question: "x".repeat(MAX_QUESTION_CHARS + 1) }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/1000/);
  });

  it("rejects a meeting filter that is not a whole number instead of widening scope", async () => {
    for (const bad of ["1", 3.5, {}, 0, -5]) {
      const res = await POST(ask({ question: "q", meetingId: bad }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/meeting/i);
    }
  });

  it("forwards bounded history and rejects malformed history", async () => {
    const seen: unknown[][] = [];
    holder.streamAnswer = (...args) => (seen.push(args), streamOf(anAnswer)());
    const history = [{ question: "a?", answer: "b." }];
    await lines(await POST(ask({ question: "q", history })));
    expect(seen[0][1]).toEqual({
      meetingId: undefined,
      history,
      signal: expect.any(AbortSignal),
    });

    for (const bad of [
      [{ question: 1, answer: "x" }],
      Array(7).fill({ question: "a", answer: "b" }),
      "nope",
      [{ question: "x".repeat(2001), answer: "b" }],
      [{ question: "a", answer: "x".repeat(6001) }],
    ]) {
      const res = await POST(ask({ question: "q", history: bad }));
      expect(res.status).toBe(400);
    }
  });

  it("does not crash when the reader goes away mid-answer", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    holder.streamAnswer = async function* () {
      yield { type: "text", text: "first" };
      yield { type: "text", text: "second" };
      yield { type: "done", answer: anAnswer };
    };

    const res = await POST(ask({ question: "q" }));
    const reader = res.body!.getReader();
    await reader.read();
    // The tab closed, the user navigated away, the connection dropped.
    await reader.cancel();

    // Writing to a closed controller used to throw here, and again in the
    // catch, and again in the finally.
    await new Promise((r) => setTimeout(r, 10));
    const crashed = quiet.mock.calls.some((c) => String(c[1]).includes("Invalid state"));
    expect(crashed).toBe(false);
    quiet.mockRestore();
  });

  it("counts an abandoned question without calling it a failure", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const logs = vi.spyOn(console, "log").mockImplementation(() => {});
    holder.streamAnswer = async function* (...args: unknown[]) {
      const { signal } = args[1] as { signal?: AbortSignal };
      yield { type: "text", text: "first" };
      await new Promise((r) => setTimeout(r, 5));
      // The SDK rejects with an abort error once the signal fires.
      if (signal?.aborted) throw new Error("Request was aborted.");
      yield { type: "done", answer: anAnswer };
    };

    const res = await POST(ask({ question: "q" }));
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();

    await new Promise((r) => setTimeout(r, 30));
    expect(errors).not.toHaveBeenCalled();
    const abandoned = logs.mock.calls.some((c) => String(c[0]).includes('"abandoned":true'));
    expect(abandoned).toBe(true);
    errors.mockRestore();
    logs.mockRestore();
  });

  it("rejects a body that is not JSON", async () => {
    const res = await POST(new Request("http://test", { method: "POST", body: "not json" }));
    expect(res.status).toBe(400);
  });

});
