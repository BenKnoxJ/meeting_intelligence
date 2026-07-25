import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { MAX_QUESTION_CHARS } from "../../../lib/limits";

// Each test installs its own fake via the holder; hooks never touch a
// mock object directly (touching one in beforeEach trips a vitest 4 bug
// that re-reports handled rejections as test failures).
const holder: { answerQuestion?: (...args: unknown[]) => unknown } = {};
vi.mock("../../../lib/llm/answer", () => ({
  answerQuestion: (...args: unknown[]) => holder.answerQuestion!(...args),
}));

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
  delete holder.answerQuestion;
});

describe("POST /api/ask", () => {
  it("never serializes a raw model error into the response", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    holder.answerQuestion = () => Promise.reject(new Error("401 invalid x-api-key: FAKE-KEY-FOR-LEAK-TEST"));
    const res = await POST(ask({ question: "q" }));
    expect(res.status).toBe(502);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("sk-ant");
    expect(text).not.toContain("x-api-key");
    quiet.mockRestore();
  });

  it("answers a question and passes the meeting filter through", async () => {
    const seen: unknown[][] = [];
    holder.answerQuestion = (...args) => (seen.push(args), Promise.resolve(anAnswer));
    const res = await POST(ask({ question: "what was decided?", meetingId: 3 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(anAnswer);
    expect(seen).toEqual([["what was decided?", { meetingId: 3, history: undefined }]]);
  });

  it("asks across all meetings when no filter is given", async () => {
    const seen: unknown[][] = [];
    holder.answerQuestion = (...args) => (seen.push(args), Promise.resolve(anAnswer));
    await POST(ask({ question: "q" }));
    expect(seen).toEqual([["q", { meetingId: undefined, history: undefined }]]);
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
    holder.answerQuestion = (...args) => (seen.push(args), Promise.resolve(anAnswer));
    const history = [{ question: "a?", answer: "b." }];
    await POST(ask({ question: "q", history }));
    expect(seen[0][1]).toEqual({ meetingId: undefined, history });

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

  it("rejects a body that is not JSON", async () => {
    const res = await POST(new Request("http://test", { method: "POST", body: "not json" }));
    expect(res.status).toBe(400);
  });

});
