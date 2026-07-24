import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { declaredOversized, MAX_UPLOAD_BYTES } from "../../../lib/limits";
import { TranscriptParseError } from "../../../lib/transcript/parse";

// Holder pattern: hooks never touch a mock object directly (doing so in
// beforeEach trips a vitest 4 bug that re-reports handled rejections).
const holder: {
  ingestTranscript?: (...args: unknown[]) => unknown;
  rows?: () => unknown;
} = {};
vi.mock("../../../lib/ingestion/ingest", () => ({
  ingestTranscript: (...args: unknown[]) => holder.ingestTranscript!(...args),
}));
vi.mock("../../../lib/db/client", () => ({
  db: () => (() => holder.rows!()) as unknown,
}));

function upload(content: string, name = "meeting.json") {
  const form = new FormData();
  form.append("file", new File([content], name, { type: "application/json" }));
  return new Request("http://test/api/meetings", { method: "POST", body: form });
}

beforeEach(() => {
  delete holder.ingestTranscript;
  delete holder.rows;
});

describe("GET /api/meetings", () => {
  it("lists meetings with their chunk counts", async () => {
    holder.rows = () => Promise.resolve([{ id: 1, title: "Product Sync", chunk_count: 4, participants: [], summary: "Roadmap agreed.", decisions: '["Dashboard first"]', action_items: [] }]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      meetings: [
        {
          id: 1,
          title: "Product Sync",
          chunk_count: 4,
          participants: [],
          summary: "Roadmap agreed.",
          decisions: ["Dashboard first"],
          action_items: [],
        },
      ],
    });
  });

  it("returns a friendly error when the list cannot be loaded", async () => {
    holder.rows = () => Promise.reject(new Error("connect ECONNREFUSED db:5432"));
    const res = await GET();
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toMatch(/meetings list/i);
    expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
  });

  it("drops unreadable participants instead of failing the whole list", async () => {
    holder.rows = () =>
      Promise.resolve([{ id: 1, title: "Sync", chunk_count: 4, participants: "{not json" }]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).meetings[0].participants).toEqual([]);
  });

  it("parses participants when the database hands them back as a string", async () => {
    holder.rows = () =>
      Promise.resolve([
        { id: 1, title: "Sync", chunk_count: 4, participants: '[{"name":"Sarah Chen","email":null}]', summary: null, decisions: [], action_items: "{broken" },
      ]);
    const res = await GET();
    const { meetings } = await res.json();
    expect(meetings[0].participants).toEqual([{ name: "Sarah Chen", email: null }]);
    expect(meetings[0].action_items).toEqual([]);
  });
});

describe("POST /api/meetings", () => {
  it("ingests an uploaded transcript and reports what was created", async () => {
    const seen: unknown[][] = [];
    holder.ingestTranscript = (...args) => (seen.push(args), Promise.resolve({ meetingId: 7, title: "Product Sync", chunkCount: 4 }));
    const res = await POST(upload('{"meeting":{}}'));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ meetingId: 7, title: "Product Sync", chunkCount: 4 });
    expect(seen).toEqual([['{"meeting":{}}', "meeting.json"]]);
  });

  it("rejects a request without a file attached", async () => {
    const res = await POST(new Request("http://test", { method: "POST", body: new FormData() }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/attach/i);
  });

  it("rejects a parsed file over the size cap", async () => {
    const res = await POST(upload("x".repeat(MAX_UPLOAD_BYTES + 1)));
    expect(res.status).toBe(413);
    expect((await res.json()).error).toMatch(/5MB/);
  });

  it("recognises an oversized declared body before parsing it", () => {
    expect(declaredOversized(String(MAX_UPLOAD_BYTES * 2))).toBe(true);
    expect(declaredOversized(String(MAX_UPLOAD_BYTES))).toBe(false);
    expect(declaredOversized("100")).toBe(false);
    expect(declaredOversized(null)).toBe(false);
    expect(declaredOversized("not-a-number")).toBe(false);
  });

  it("normalises pasted plain text with a title into a meeting", async () => {
    const seen: unknown[][] = [];
    holder.ingestTranscript = (...args) => (seen.push(args), Promise.resolve({ meetingId: 9, title: "Standup", chunkCount: 2 }));
    const form = new FormData();
    form.append("content", "Sarah Chen: morning all.\nJames Okafor: morning, let's begin.");
    form.append("title", "Standup");
    const res = await POST(new Request("http://test", { method: "POST", body: form }));
    expect(res.status).toBe(201);
    const raw = seen[0][0] as string;
    expect(JSON.parse(raw).meeting.title).toBe("Standup");
    expect(JSON.parse(raw).transcript).toHaveLength(2);
    expect(seen[0][1]).toBe("pasted-transcript");
  });

  it("gives the normaliser's plain message when pasted text has no title", async () => {
    const form = new FormData();
    form.append("content", "Sarah: hi.\nJames: hello.");
    const res = await POST(new Request("http://test", { method: "POST", body: form }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/title/i);
  });

  it("uses the file name as the title for an uploaded VTT export", async () => {
    const seen: unknown[][] = [];
    holder.ingestTranscript = (...args) => (seen.push(args), Promise.resolve({ meetingId: 9, title: "weekly sync", chunkCount: 2 }));
    const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Sarah Chen>Hello there team.</v>\n\n00:00:04.000 --> 00:00:06.000\n<v James Okafor>Hello Sarah.</v>\n";
    const res = await POST(upload(vtt, "weekly sync.vtt"));
    expect(res.status).toBe(201);
    expect(JSON.parse(seen[0][0] as string).meeting.title).toBe("weekly sync");
  });

  it("caps pasted content by bytes, not characters", async () => {
    const form = new FormData();
    form.append("content", "€".repeat(2 * 1024 * 1024));
    form.append("title", "Big");
    const res = await POST(new Request("http://test", { method: "POST", body: form }));
    expect(res.status).toBe(413);
  });

  it("rejects an unreadable pasted date", async () => {
    const form = new FormData();
    form.append("content", "Sarah Chen: hi.\nJames Okafor: hello.");
    form.append("title", "Sync");
    form.append("held_at", "next tuesday");
    const res = await POST(new Request("http://test", { method: "POST", body: form }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/date/i);
  });

  it("returns the parser's message for an invalid transcript", async () => {
    holder.ingestTranscript = () => Promise.reject(new TranscriptParseError(["meeting.title: required"]));
    const res = await POST(upload("{}"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("meeting.title");
  });

  it("hides internal errors behind a friendly message", async () => {
    holder.ingestTranscript = () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.5:5432 password=hunter2"));
    const res = await POST(upload("{}"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).not.toContain("ECONNREFUSED");
    expect(body.error).not.toContain("hunter2");
  });
});
