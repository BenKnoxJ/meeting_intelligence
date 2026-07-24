import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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

function fakeEmbed() {
  const calls: { texts: string[]; inputType: string }[] = [];
  const embed = async (texts: string[], inputType: "document" | "query") => {
    calls.push({ texts, inputType });
    return texts.map((_, i) => [i + 0.5, 2, 3]);
  };
  return { embed, calls };
}

const sampleRaw = readFileSync(
  join(process.cwd(), "samples/product-sync-q3-roadmap.json"),
  "utf8",
);

describe("ingestTranscript", () => {
  it("writes the meeting first, then every chunk, inside a transaction", async () => {
    const { sql, queries, beginCalls } = fakeSql();
    const { embed } = fakeEmbed();
    const result = await ingestTranscript(sampleRaw, "product-sync.json", { embed, sql });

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
    await ingestTranscript(sampleRaw, null, { embed, sql });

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
    await ingestTranscript(sampleRaw, null, { embed, sql });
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
    const result = await ingestTranscript(sampleRaw, null, { embed, sql });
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
    await expect(ingestTranscript(sampleRaw, null, { embed, sql })).rejects.toThrow(
      "voyage down",
    );
    expect(beginCalls()).toBe(0);
    expect(queries).toHaveLength(0);
  });

  it("propagates a failed chunk insert out of the transaction", async () => {
    const { sql } = fakeSql({ failOnChunkInsert: true });
    const { embed } = fakeEmbed();
    await expect(ingestTranscript(sampleRaw, null, { embed, sql })).rejects.toThrow(
      "insert failed",
    );
  });
});
