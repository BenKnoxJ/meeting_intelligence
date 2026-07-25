import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ingestTranscript } from "./ingest";

type Query = { text: string; values: unknown[] };

// Minimal stand-in for the postgres.js client: records every query, hands
// back a meeting id, and can be told to fail on chunk inserts.
function fakeSql(opts: { failOnChunkInsert?: boolean } = {}) {
  const queries: Query[] = [];
  let beginCalls = 0;
  const run = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    if (opts.failOnChunkInsert && text.includes("insert into chunks")) {
      throw new Error("insert failed");
    }
    queries.push({ text, values });
    return text.includes("returning id") ? [{ id: 42 }] : [];
  };
  const sql = Object.assign(run, {
    begin: async (cb: (tx: typeof run) => Promise<unknown>) => {
      beginCalls++;
      return cb(run);
    },
  });
  return { sql: sql as never, queries, beginCalls: () => beginCalls };
}

const aRecord = {
  summary: "Roadmap agreed.",
  decisions: ["Dashboard first"],
  actionItems: [{ owner: "Sarah Chen", item: "Kick off migration", due: null }],
};

function fakeExtract(result: unknown = aRecord) {
  return async () => {
    if (result instanceof Error) throw result;
    return result as never;
  };
}

function fakeEmbed() {
  const calls: { texts: string[]; inputType: string }[] = [];
  const embed = async (texts: string[], inputType: "document" | "query") => {
    calls.push({ texts, inputType });
    return texts.map((_, i) => [i + 0.5, 2, 3]);
  };
  return { embed, calls };
}

// No unit test may reach the real model. Tests that care about contexts
// inject their own contextualise through deps; everything else gets nulls,
// which is the documented degrade path.
vi.mock("../llm/contextualise", () => ({
  contextualiseChunks: async (_p: unknown, chunks: unknown[]) => chunks.map(() => null),
}));

function fakeContextualise(prefix = "About the roadmap meeting") {
  const calls: { chunkCount: number }[] = [];
  const contextualise = async (_parsed: unknown, chunks: { content: string }[]) => {
    calls.push({ chunkCount: chunks.length });
    return chunks.map((_, i) => `${prefix} ${i}`);
  };
  return { contextualise, calls };
}

const sampleRaw = readFileSync(
  join(process.cwd(), "samples/product-sync-q3-roadmap.json"),
  "utf8",
);

describe("ingestTranscript", () => {
  it("writes the meeting first, then every chunk, inside a transaction", async () => {
    const { sql, queries, beginCalls } = fakeSql();
    const { embed } = fakeEmbed();
    const result = await ingestTranscript(sampleRaw, "product-sync.json", { embed, sql, extract: fakeExtract() });

    expect(result.meetingId).toBe(42);
    expect(result.title).toBe("Product Sync — Q3 Roadmap");
    expect(result.chunkCount).toBeGreaterThan(0);
    expect(beginCalls()).toBe(1);
    expect(queries[0].text).toContain("insert into meetings");
    const chunkInserts = queries.slice(1);
    expect(chunkInserts).toHaveLength(result.chunkCount);
    for (const q of chunkInserts) expect(q.text).toContain("insert into chunks");
  });

  it("serializes participants as JSON and the embedding as a vector literal", async () => {
    const { sql, queries } = fakeSql();
    const { embed } = fakeEmbed();
    await ingestTranscript(sampleRaw, null, { embed, sql, extract: fakeExtract() });

    const participants = queries[0].values[2];
    expect(typeof participants).toBe("string");
    expect(JSON.parse(participants as string)[0]).toHaveProperty("name");

    const firstChunk = queries[1];
    const vector = firstChunk.values.find(
      (v) => typeof v === "string" && (v as string).startsWith("["),
    );
    expect(vector).toBe("[0.5,2,3]");
  });

  it("stores meeting_id, sequential chunk_index and integer seconds on every chunk", async () => {
    const { sql, queries } = fakeSql();
    const { embed } = fakeEmbed();
    await ingestTranscript(sampleRaw, null, { embed, sql, extract: fakeExtract() });
    queries.slice(1).forEach((q, i) => {
      expect(q.values[0]).toBe(42);
      expect(q.values[1]).toBe(i);
      expect(Number.isInteger(q.values[3])).toBe(true);
      expect(Number.isInteger(q.values[4])).toBe(true);
    });
  });

  it("embeds every chunk's content in order, tagged as documents", async () => {
    const { sql } = fakeSql();
    const { embed, calls } = fakeEmbed();
    const result = await ingestTranscript(sampleRaw, null, { embed, sql, extract: fakeExtract() });
    expect(calls).toHaveLength(1);
    expect(calls[0].inputType).toBe("document");
    expect(calls[0].texts).toHaveLength(result.chunkCount);
    expect(calls[0].texts[0]).toContain(":");
  });

  it("writes nothing at all when embedding fails", async () => {
    const { sql, queries, beginCalls } = fakeSql();
    const embed = async () => {
      throw new Error("voyage down");
    };
    await expect(ingestTranscript(sampleRaw, null, { embed, sql, extract: fakeExtract() })).rejects.toThrow(
      "voyage down",
    );
    expect(beginCalls()).toBe(0);
    expect(queries).toHaveLength(0);
  });

  it("stores the extracted record on the meeting row", async () => {
    const { sql, queries } = fakeSql();
    const { embed } = fakeEmbed();
    await ingestTranscript(sampleRaw, null, { embed, sql, extract: fakeExtract() });
    const meeting = queries[0];
    expect(meeting.text).toContain("summary");
    expect(meeting.values).toContain("Roadmap agreed.");
    const decisions = meeting.values.find((v) => typeof v === "string" && (v as string).includes("Dashboard first"));
    expect(decisions).toBeDefined();
    const items = meeting.values.find((v) => typeof v === "string" && (v as string).includes("Kick off migration"));
    expect(items).toBeDefined();
  });

  it("still ingests when extraction fails, with an empty record", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { sql, queries } = fakeSql();
      const { embed } = fakeEmbed();
      const result = await ingestTranscript(sampleRaw, null, {
        embed,
        sql,
        extract: fakeExtract(new Error("model unavailable")),
      });
      expect(result.chunkCount).toBeGreaterThan(0);
      expect(queries[0].values).not.toContain("Roadmap agreed.");
      expect(queries[0].values.filter((v) => v === "[]")).toHaveLength(2);
    } finally {
      quiet.mockRestore();
    }
  });

  it("refuses a transcript too large to ingest in one go", async () => {
    const utterances = Array.from({ length: 300 }, (_, i) => ({
      speaker: i % 2 ? "James Okafor" : "Sarah Chen",
      start_time: i * 10,
      end_time: i * 10 + 9,
      text: `point ${i} ` + "budget planning detail ".repeat(40).trim(),
    }));
    const raw = JSON.stringify({ meeting: { title: "Marathon" }, transcript: utterances });
    const { sql, queries } = fakeSql();
    const { embed, calls } = fakeEmbed();
    await expect(ingestTranscript(raw, null, { embed, sql, extract: fakeExtract() })).rejects.toThrow(
      /too large/,
    );
    // Refusal happens before any paid call or database write.
    expect(calls).toHaveLength(0);
    expect(queries).toHaveLength(0);
  });

  it("propagates a failed chunk insert out of the transaction", async () => {
    const { sql } = fakeSql({ failOnChunkInsert: true });
    const { embed } = fakeEmbed();
    await expect(ingestTranscript(sampleRaw, null, { embed, sql, extract: fakeExtract() })).rejects.toThrow(
      "insert failed",
    );
  });
});

describe("chunk context (ADR 021)", () => {
  it("stores each chunk's context and embeds it ahead of the chunk text", async () => {
    const { sql, queries } = fakeSql();
    const { embed, calls } = fakeEmbed();
    const { contextualise } = fakeContextualise();

    await ingestTranscript(sampleRaw, null, {
      embed,
      sql,
      extract: fakeExtract(),
      contextualise,
    });

    // What gets embedded is the context, a blank line, then the spoken text.
    expect(calls[0].texts[0]).toMatch(/^About the roadmap meeting 0\n\n/);
    // What gets stored keeps them in separate columns.
    const chunkInserts = queries.filter((q) => q.text.includes("insert into chunks"));
    expect(chunkInserts.length).toBeGreaterThan(0);
    // Context travels as its own insert value, not glued into the content.
    expect(chunkInserts[0].values).toContain("About the roadmap meeting 0");
  });

  it("falls back to the plain chunk text when a context is missing", async () => {
    const { sql } = fakeSql();
    const { embed, calls } = fakeEmbed();
    const contextualise = async (_p: unknown, chunks: { content: string }[]) =>
      chunks.map(() => null);

    await ingestTranscript(sampleRaw, null, { embed, sql, extract: fakeExtract(), contextualise });

    expect(calls[0].texts[0]).not.toContain("\n\nnull");
    expect(calls[0].texts[0]).not.toMatch(/^null/);
  });
});
