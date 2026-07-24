import { describe, expect, it } from "vitest";
import { searchChunks, RRF_K, ARM_LIMIT, FINAL_LIMIT } from "./search";

type Row = {
  id: number;
  meeting_id: number;
  title: string;
  held_at: string | null;
  chunk_index: number;
  speakers: string[];
  start_seconds: number;
  end_seconds: number;
  content: string;
};

function row(id: number, overrides: Partial<Row> = {}): Row {
  return {
    id,
    meeting_id: 1,
    title: "Product Sync",
    held_at: "2026-07-14T09:30:00.000Z",
    chunk_index: id,
    speakers: ["Sarah Chen"],
    start_seconds: id * 10,
    end_seconds: id * 10 + 9,
    content: `chunk ${id} content`,
    ...overrides,
  };
}

// Stand-in for the postgres.js client: hands the vector arm and keyword arm
// their configured rows, and records each query's text and values.
function fakeSql(vectorRows: Row[], keywordRows: Row[]) {
  const queries: { text: string; values: unknown[] }[] = [];
  const run = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    queries.push({ text, values });
    if (text.includes("<=>")) return vectorRows;
    if (text.includes("websearch_to_tsquery")) return keywordRows;
    return [];
  };
  return { sql: run as never, queries };
}

function fakeEmbed() {
  const calls: { texts: string[]; inputType: string }[] = [];
  const embed = async (texts: string[], inputType: "document" | "query") => {
    calls.push({ texts, inputType });
    return texts.map(() => [0.1, 0.2, 0.3]);
  };
  return { embed, calls };
}

describe("searchChunks", () => {
  it("embeds the question once, in query mode", async () => {
    const { sql } = fakeSql([row(1)], [row(2)]);
    const { embed, calls } = fakeEmbed();
    await searchChunks("what was decided?", {}, { embed, sql });
    expect(calls).toEqual([{ texts: ["what was decided?"], inputType: "query" }]);
  });

  it("runs a vector arm and a keyword arm, each capped at the arm limit", async () => {
    const { sql, queries } = fakeSql([row(1)], [row(2)]);
    const { embed } = fakeEmbed();
    await searchChunks("what was decided?", {}, { embed, sql });
    expect(queries).toHaveLength(2);
    const vector = queries.find((q) => q.text.includes("<=>"))!;
    const keyword = queries.find((q) => q.text.includes("websearch_to_tsquery"))!;
    expect(vector.values).toContain(ARM_LIMIT);
    expect(keyword.values).toContain(ARM_LIMIT);
    expect(vector.values).toContain("[0.1,0.2,0.3]");
    expect(keyword.values).toContain("what was decided?");
  });

  it("ranks a chunk found by both arms above chunks found by one", async () => {
    const both = row(7);
    const results = await (async () => {
      const { sql } = fakeSql([both, row(1), row(2)], [row(3), both, row(4)]);
      const { embed } = fakeEmbed();
      return searchChunks("q", {}, { embed, sql });
    })();
    expect(results[0].chunkId).toBe(7);
  });

  it("scores with the standard RRF constant", async () => {
    const { sql } = fakeSql([row(1)], []);
    const { embed } = fakeEmbed();
    const results = await searchChunks("q", {}, { embed, sql });
    // Single arm, rank 1: score must be exactly 1/(60+1).
    expect(results[0].score).toBeCloseTo(1 / (RRF_K + 1), 10);
  });

  it("returns each chunk once even when both arms find it", async () => {
    const dup = row(5);
    const { sql } = fakeSql([dup, row(1)], [dup, row(2)]);
    const { embed } = fakeEmbed();
    const results = await searchChunks("q", {}, { embed, sql });
    expect(results.filter((r) => r.chunkId === 5)).toHaveLength(1);
  });

  it("caps the fused list at the final limit", async () => {
    const vectorRows = Array.from({ length: 30 }, (_, i) => row(i + 1));
    const keywordRows = Array.from({ length: 30 }, (_, i) => row(i + 101));
    const { sql } = fakeSql(vectorRows, keywordRows);
    const { embed } = fakeEmbed();
    const results = await searchChunks("q", {}, { embed, sql });
    expect(results).toHaveLength(FINAL_LIMIT);
  });

  it("applies the meeting filter to both arms when given", async () => {
    const { sql, queries } = fakeSql([row(1)], [row(2)]);
    const { embed } = fakeEmbed();
    await searchChunks("q", { meetingId: 42 }, { embed, sql });
    for (const q of queries) {
      expect(q.text).toContain("meeting_id");
      expect(q.values).toContain(42);
    }
  });

  it("does not filter by meeting when no filter is given", async () => {
    const { sql, queries } = fakeSql([row(1)], [row(2)]);
    const { embed } = fakeEmbed();
    await searchChunks("q", {}, { embed, sql });
    for (const q of queries) expect(q.values).not.toContain(42);
  });

  it("carries full citation metadata on every result", async () => {
    const { sql } = fakeSql(
      [row(9, { title: "Postmortem", speakers: ["Ana", "Dev"], start_seconds: 30, end_seconds: 55 })],
      [],
    );
    const { embed } = fakeEmbed();
    const [result] = await searchChunks("q", {}, { embed, sql });
    expect(result).toMatchObject({
      chunkId: 9,
      meetingId: 1,
      chunkIndex: 9,
      meetingTitle: "Postmortem",
      heldAt: "2026-07-14T09:30:00.000Z",
      speakers: ["Ana", "Dev"],
      startSeconds: 30,
      endSeconds: 55,
      content: "chunk 9 content",
    });
  });

  it("breaks score ties deterministically", async () => {
    // Two chunks each at rank 1 of one arm: identical scores.
    const { sql } = fakeSql([row(8)], [row(3)]);
    const { embed } = fakeEmbed();
    const first = await searchChunks("q", {}, { embed, sql });
    const second = await searchChunks("q", {}, { embed, sql });
    expect(first.map((r) => r.chunkId)).toEqual(second.map((r) => r.chunkId));
    expect(first.map((r) => r.chunkId)).toEqual([3, 8]);
  });

  it("orders the keyword arm by rank, best first", async () => {
    const { sql, queries } = fakeSql([row(1)], [row(2)]);
    const { embed } = fakeEmbed();
    await searchChunks("q", {}, { embed, sql });
    const keyword = queries.find((q) => q.text.includes("websearch_to_tsquery"))!;
    expect(keyword.text).toMatch(/order by ts_rank\([\s\S]*\) desc/);
  });

  it("keeps the best-scored chunks when cutting to the final limit", async () => {
    // Chunk 30 is last in the vector arm but first in the keyword arm — its
    // fused score beats every single-arm chunk, so it must survive the cut
    // and lead the results even though it was inserted late.
    const vectorRows = Array.from({ length: 30 }, (_, i) => row(i + 1));
    const keywordRows = [row(30), ...Array.from({ length: 29 }, (_, i) => row(i + 101))];
    const { sql } = fakeSql(vectorRows, keywordRows);
    const { embed } = fakeEmbed();
    const results = await searchChunks("q", {}, { embed, sql });
    expect(results).toHaveLength(FINAL_LIMIT);
    expect(results[0].chunkId).toBe(30);
  });

  it("rejects a blank question", async () => {
    const { sql, queries } = fakeSql([], []);
    const { embed } = fakeEmbed();
    await expect(searchChunks("   ", {}, { embed, sql })).rejects.toThrow(/question/i);
    expect(queries).toHaveLength(0);
  });

  it("returns an empty list when neither arm matches", async () => {
    const { sql } = fakeSql([], []);
    const { embed } = fakeEmbed();
    expect(await searchChunks("q", {}, { embed, sql })).toEqual([]);
  });
});
