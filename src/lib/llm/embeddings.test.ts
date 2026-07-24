import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  embedTexts,
  EmbeddingError,
  EMBEDDING_DIMENSIONS,
  resetEmbedPacing,
} from "./embeddings";

beforeEach(() => {
  process.env.VOYAGE_API_KEY = "test-key";
  resetEmbedPacing();
});

type Call = { url: string; body: Record<string, unknown> };

// Builds a fetch stub that records calls and replays the given responses in
// order. Vectors are echoed back sized to whatever dimension is asked for.
function fakeVoyage(
  responses: Array<{
    status?: number;
    retryAfter?: string;
    dimensions?: number;
    reverseIndices?: boolean;
    dropLast?: boolean;
    poisonValues?: boolean;
  }>,
  calls: Call[] = [],
) {
  let call = 0;
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ url: String(url), body });
    const spec = responses[Math.min(call++, responses.length - 1)];
    if (spec.status && spec.status !== 200) {
      return {
        ok: false,
        status: spec.status,
        headers: new Headers(spec.retryAfter ? { "retry-after": spec.retryAfter } : {}),
        text: async () => "error body",
      } as Response;
    }
    const input = body.input as string[];
    const dims = spec.dimensions ?? EMBEDDING_DIMENSIONS;
    let data = input.map((_, i) => ({
      index: i,
      embedding: spec.poisonValues
        ? [null, ...Array(dims - 1).fill(i + 1)]
        : Array(dims).fill(i + 1),
    }));
    if (spec.reverseIndices) data = [...data].reverse();
    if (spec.dropLast) data = data.slice(0, -1);
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ data }),
    } as Response;
  }) as typeof fetch;
  return { fetchFn, calls };
}

describe("embedTexts", () => {
  it("sends one request with model, input type and pinned dimensions", async () => {
    const { fetchFn, calls } = fakeVoyage([{}]);
    const vectors = await embedTexts(["hello", "world"], "document", fetchFn);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.input).toEqual(["hello", "world"]);
    expect(calls[0].body.input_type).toBe("document");
    expect(calls[0].body.output_dimension).toBe(EMBEDDING_DIMENSIONS);
    expect(typeof calls[0].body.model).toBe("string");
    expect(vectors).toHaveLength(2);
    expect(vectors[0]).toHaveLength(EMBEDDING_DIMENSIONS);
  });

  it("splits requests so each batch stays under the token budget", async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn, calls } = fakeVoyage([{}]);
      // ~4000 estimated tokens each (4 chars per token), so two per 8k batch;
      // the second batch paces into the next minute window.
      const big = "x".repeat(16000);
      const promise = embedTexts([big, big, big], "document", fetchFn);
      await vi.advanceTimersByTimeAsync(61_000);
      const vectors = await promise;
      expect(calls).toHaveLength(2);
      expect((calls[0].body.input as string[]).length).toBe(2);
      expect((calls[1].body.input as string[]).length).toBe(1);
      expect(vectors).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps vectors in input order across batches", async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn } = fakeVoyage([{}]);
      const big = "x".repeat(16000);
      const promise = embedTexts([big, big, big], "document", fetchFn);
      await vi.advanceTimersByTimeAsync(61_000);
      const vectors = await promise;
      // The stub encodes the within-batch position into the vector values:
      // batch 1 gives [1..], [2..] and batch 2 gives [1..] again.
      expect(vectors.map((v) => v[0])).toEqual([1, 2, 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits out a rate limit response and retries once", async () => {
    const { fetchFn, calls } = fakeVoyage([{ status: 429, retryAfter: "0" }, {}]);
    const vectors = await embedTexts(["hello"], "query", fetchFn);
    expect(calls).toHaveLength(2);
    expect(vectors).toHaveLength(1);
  });

  it("gives up after a second rate limit response", async () => {
    const { fetchFn } = fakeVoyage([{ status: 429, retryAfter: "0" }]);
    await expect(embedTexts(["hello"], "query", fetchFn)).rejects.toThrow(/rate limit/i);
  });

  it("reports other API failures with their status", async () => {
    const { fetchFn } = fakeVoyage([{ status: 401 }]);
    await expect(embedTexts(["hello"], "document", fetchFn)).rejects.toThrow(/401/);
  });

  it("rejects vectors of the wrong dimension with a clear message", async () => {
    const { fetchFn } = fakeVoyage([{ dimensions: 512 }]);
    await expect(embedTexts(["hello"], "document", fetchFn)).rejects.toThrow(/1024/);
  });

  it("returns an empty list without calling the API", async () => {
    const { fetchFn, calls } = fakeVoyage([{}]);
    expect(await embedTexts([], "document", fetchFn)).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("paces a second batch into the next rate-limit window", async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn, calls } = fakeVoyage([{}]);
      // ~8k estimated tokens each, so one per batch — together they exceed
      // the 10k-per-minute budget and the second must wait for a new window.
      const big = "x".repeat(32000);
      const promise = embedTexts([big, big], "document", fetchFn);
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(60_000);
      const vectors = await promise;
      expect(calls).toHaveLength(2);
      expect(vectors).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the pacing meter across separate calls", async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn, calls } = fakeVoyage([{}]);
      const big = "x".repeat(32000);
      await embedTexts([big], "document", fetchFn);
      expect(calls).toHaveLength(1);
      // A second call in the same minute must wait for a fresh window, even
      // though it is a new invocation — the meter is shared.
      const promise = embedTexts([big], "document", fetchFn);
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(60_000);
      await promise;
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects vectors containing non-numeric values", async () => {
    const { fetchFn } = fakeVoyage([{ poisonValues: true }]);
    await expect(embedTexts(["hello"], "document", fetchFn)).rejects.toThrow(/numeric/);
    await expect(
      embedTexts(["hello"], "document", fakeVoyage([{ poisonValues: true }]).fetchFn),
    ).rejects.toBeInstanceOf(EmbeddingError);
  });

  it("does not pace when everything fits one window", async () => {
    const { fetchFn, calls } = fakeVoyage([{}]);
    const vectors = await embedTexts(["a", "b", "c"], "document", fetchFn);
    expect(calls).toHaveLength(1);
    expect(vectors).toHaveLength(3);
  });

  it("waits 30 seconds when Retry-After is missing or unreadable", async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn, calls } = fakeVoyage([{ status: 429, retryAfter: "soon" }, {}]);
      const promise = embedTexts(["hello"], "query", fetchFn);
      await vi.advanceTimersByTimeAsync(29_000);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_500);
      await promise;
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits 30 seconds when Retry-After is absent entirely", async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn, calls } = fakeVoyage([{ status: 429 }, {}]);
      const promise = embedTexts(["hello"], "query", fetchFn);
      await vi.advanceTimersByTimeAsync(29_000);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_500);
      await promise;
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("caps an absurd Retry-After instead of hanging", async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn, calls } = fakeVoyage([{ status: 429, retryAfter: "86400" }, {}]);
      const promise = embedTexts(["hello"], "query", fetchFn);
      await vi.advanceTimersByTimeAsync(61_000);
      await promise;
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reorders response entries by their index field", async () => {
    const { fetchFn } = fakeVoyage([{ reverseIndices: true }]);
    const vectors = await embedTexts(["first", "second"], "document", fetchFn);
    expect(vectors[0][0]).toBe(1);
    expect(vectors[1][0]).toBe(2);
  });

  it("rejects a response with the wrong number of vectors", async () => {
    const { fetchFn } = fakeVoyage([{ dropLast: true }]);
    await expect(embedTexts(["first", "second"], "document", fetchFn)).rejects.toThrow(
      /2 texts/,
    );
  });

  it("never puts more than 128 texts in one request", async () => {
    const { fetchFn, calls } = fakeVoyage([{}]);
    const vectors = await embedTexts(Array(130).fill("hi"), "document", fetchFn);
    expect(calls).toHaveLength(2);
    expect((calls[0].body.input as string[]).length).toBe(128);
    expect((calls[1].body.input as string[]).length).toBe(2);
    expect(vectors).toHaveLength(130);
  });

  it("fails up front when the API key is missing", async () => {
    delete process.env.VOYAGE_API_KEY;
    const { fetchFn, calls } = fakeVoyage([{}]);
    await expect(embedTexts(["hello"], "document", fetchFn)).rejects.toThrow(/VOYAGE_API_KEY/);
    expect(calls).toHaveLength(0);
  });

  it("throws EmbeddingError instances", async () => {
    const { fetchFn } = fakeVoyage([{ status: 500 }]);
    await expect(embedTexts(["hello"], "document", fetchFn)).rejects.toBeInstanceOf(
      EmbeddingError,
    );
  });
});
