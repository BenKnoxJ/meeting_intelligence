// Voyage embeddings client. Plain fetch, no SDK: the call is small enough
// that a dependency buys nothing.
const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";

// Pinned and asserted so a config-driven model swap that changes dimensions
// fails here with a clear message, not at the database with a vague one.
export const EMBEDDING_DIMENSIONS = 1024;

// The free tier allows 10k tokens per minute. Each request stays under
// 8k estimated tokens (4 chars per token, close enough for budgeting) and
// consecutive batches are paced so a rolling minute never exceeds the
// budget either — otherwise any transcript needing two batches would 429.
const BATCH_TOKEN_BUDGET = 8000;
const WINDOW_TOKEN_BUDGET = 10000;
const WINDOW_MS = 60_000;
const MAX_BATCH_TEXTS = 128;
const estimateTokens = (text: string) => Math.ceil(text.length / 4);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The pacing meter lives at module level so the budget holds for the whole
// process — a multi-file seed or back-to-back uploads share one meter, not
// a fresh one per call.
let windowStart = 0;
let windowTokens = 0;

export function resetEmbedPacing() {
  windowStart = 0;
  windowTokens = 0;
}

export class EmbeddingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmbeddingError";
  }
}

function toBatches(texts: string[]): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  let batchTokens = 0;
  for (const text of texts) {
    const tokens = estimateTokens(text);
    if (batch.length && (batchTokens + tokens > BATCH_TOKEN_BUDGET || batch.length >= MAX_BATCH_TEXTS)) {
      batches.push(batch);
      batch = [];
      batchTokens = 0;
    }
    batch.push(text);
    batchTokens += tokens;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

async function requestBatch(
  batch: string[],
  inputType: "document" | "query",
  apiKey: string,
  fetchFn: typeof fetch,
  retried = false,
): Promise<number[][]> {
  const res = await fetchFn(VOYAGE_URL, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.EMBEDDING_MODEL ?? "voyage-4-lite",
      input: batch,
      input_type: inputType,
      output_dimension: EMBEDDING_DIMENSIONS,
    }),
  });

  if (res.status === 429) {
    if (retried) throw new EmbeddingError("embedding API rate limit hit twice, giving up");
    // Retry-After can be absent, non-numeric (HTTP-date form) or absurd;
    // fall back to 30s and never wait more than a minute. The null/empty
    // check matters: Number(null) is 0, which would mean no wait at all.
    const raw = res.headers.get("retry-after");
    const header = raw === null || raw.trim() === "" ? NaN : Number(raw);
    const waitSeconds = Number.isFinite(header) ? Math.min(Math.max(header, 0), 60) : 30;
    await sleep(waitSeconds * 1000);
    return requestBatch(batch, inputType, apiKey, fetchFn, true);
  }
  if (!res.ok) {
    throw new EmbeddingError(`embedding API returned ${res.status}: ${await res.text()}`);
  }

  const payload = (await res.json()) as { data: Array<{ index: number; embedding: number[] }> };
  const vectors = [...payload.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
  if (vectors.length !== batch.length) {
    throw new EmbeddingError(
      `embedding API returned ${vectors.length} vectors for ${batch.length} texts`,
    );
  }
  for (const vector of vectors) {
    if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS) {
      throw new EmbeddingError(
        `expected ${EMBEDDING_DIMENSIONS}-dimension vectors, got ${Array.isArray(vector) ? vector.length : typeof vector} — model and schema disagree`,
      );
    }
    if (!vector.every((value) => typeof value === "number" && Number.isFinite(value))) {
      throw new EmbeddingError("embedding API returned non-numeric vector values");
    }
  }
  return vectors;
}

export async function embedTexts(
  texts: string[],
  inputType: "document" | "query",
  fetchFn: typeof fetch = fetch,
): Promise<number[][]> {
  if (!texts.length) return [];
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey) throw new EmbeddingError("VOYAGE_API_KEY is not set");

  const vectors: number[][] = [];
  for (const batch of toBatches(texts)) {
    const tokens = batch.reduce((sum, text) => sum + estimateTokens(text), 0);
    const now = Date.now();
    if (now - windowStart >= WINDOW_MS) {
      windowStart = now;
      windowTokens = 0;
    }
    if (windowTokens + tokens > WINDOW_TOKEN_BUDGET) {
      await sleep(windowStart + WINDOW_MS - now);
      windowStart = Date.now();
      windowTokens = 0;
    }
    windowTokens += tokens;
    vectors.push(...(await requestBatch(batch, inputType, apiKey, fetchFn)));
  }
  return vectors;
}
