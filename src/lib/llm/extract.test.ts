import { beforeEach, describe, expect, it } from "vitest";
import { extractMeetingRecord, ExtractionError, type ExtractClient } from "./extract";
import type { ParsedTranscript } from "../transcript/parse";

beforeEach(() => {
  process.env.GENERATION_MODEL = "claude-haiku-4-5";
});

const parsed: ParsedTranscript = {
  title: "Steering Committee",
  heldAt: new Date("2026-07-08T13:00:00Z"),
  participants: [
    { name: "Maya Iyer", email: null },
    { name: "Gareth Lloyd", email: null },
  ],
  durationSeconds: 4500,
  utterances: [
    { speaker: "Maya Iyer", startTime: 4, endTime: 12, text: "We need to move go-live." },
    { speaker: "Gareth Lloyd", startTime: 13, endTime: 20, text: "Agreed, the 22nd it is." },
  ],
};

const goodRecord = JSON.stringify({
  summary: "The committee agreed to move go-live.",
  decisions: ["Go-live moves to 22 September"],
  action_items: [{ owner: "Maya Iyer", item: "Circulate revised plan", due: "15 July" }],
});

function fakeModel(text = goodRecord) {
  const calls: Array<{ model: string; temperature?: number; system: string; messages: Array<{ content: string }> }> = [];
  const client: ExtractClient = {
    messages: {
      create: async (req) => {
        calls.push(req as never);
        return {
          content: [{ type: "text", text }],
          stop_reason: text.endsWith("}") || text.endsWith("```") ? "end_turn" : "max_tokens",
          usage: { input_tokens: 10, output_tokens: 5 },
        };
      },
    },
  };
  return { client, calls };
}

describe("extractMeetingRecord", () => {
  it("sends the full transcript with speakers, the title and the strict rules", async () => {
    const { client, calls } = fakeModel();
    await extractMeetingRecord(parsed, { client });
    const user = calls[0].messages[0].content;
    expect(user).toContain("Steering Committee");
    expect(user).toContain("Maya Iyer: We need to move go-live.");
    expect(user).toContain("Gareth Lloyd: Agreed, the 22nd it is.");
    expect(calls[0].system).toMatch(/only.*(said|transcript)/i);
    expect(calls[0].system).toContain('"summary"');
    expect(calls[0].model).toBe("claude-haiku-4-5");
    expect(calls[0].temperature).toBe(0);
  });

  it("parses a valid response into a typed record", async () => {
    const { client } = fakeModel();
    const record = await extractMeetingRecord(parsed, { client });
    expect(record).toEqual({
      summary: "The committee agreed to move go-live.",
      decisions: ["Go-live moves to 22 September"],
      actionItems: [{ owner: "Maya Iyer", item: "Circulate revised plan", due: "15 July" }],
    });
  });

  it("tolerates a fenced code block around the JSON", async () => {
    const { client } = fakeModel("```json\n" + goodRecord + "\n```");
    const record = await extractMeetingRecord(parsed, { client });
    expect(record.decisions).toHaveLength(1);
  });

  it("accepts a meeting with no decisions or action items", async () => {
    const { client } = fakeModel(JSON.stringify({ summary: "A catch-up.", decisions: [], action_items: [] }));
    const record = await extractMeetingRecord(parsed, { client });
    expect(record.decisions).toEqual([]);
    expect(record.actionItems).toEqual([]);
  });

  it("reports a truncated record clearly instead of a JSON error", async () => {
    const { client } = fakeModel('{"summary": "long meeting", "decisions": ["a", "b", "c"');
    await expect(extractMeetingRecord(parsed, { client })).rejects.toThrow(/cut off/i);
  });

  it("throws ExtractionError on non-JSON output", async () => {
    const { client } = fakeModel("Sorry, here are the decisions as bullet points:");
    await expect(extractMeetingRecord(parsed, { client })).rejects.toBeInstanceOf(ExtractionError);
  });

  it("throws ExtractionError when the shape is wrong", async () => {
    const { client } = fakeModel(JSON.stringify({ summary: "", decisions: "none" }));
    await expect(extractMeetingRecord(parsed, { client })).rejects.toBeInstanceOf(ExtractionError);
  });
});
