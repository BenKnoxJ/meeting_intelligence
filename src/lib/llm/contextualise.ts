import Anthropic from "@anthropic-ai/sdk";
import type { ParsedTranscript } from "../transcript/parse";
import type { Chunk } from "../transcript/chunk";

// One situating sentence per chunk, written at ingest with the whole
// transcript in view (ADR 021). The sentence is stored next to the chunk and
// folded into what gets embedded and keyword-indexed, never into what gets
// quoted: a chunk about "delivery rate 99.7 percent" that never names the
// vendor becomes findable by a question about the vendor, while citations
// keep showing only what was actually said.

const SYSTEM = `You write search context for fragments of a meeting transcript.

Rules:
- One sentence only. No preamble, no quotes around it.
- Say what the fragment is part of: the meeting, the topic under discussion, and the names involved, so a search for any of those finds the fragment.
- Use only what the transcript says. Never add outside knowledge.`;

// Same boundary discipline as the answer and extraction paths: transcript
// text cannot read as prompt scaffolding.
const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

interface ContentBlock {
  type: "text";
  text: string;
  cache_control?: { type: "ephemeral" };
}

export interface ContextClient {
  messages: {
    create(req: {
      model: string;
      max_tokens: number;
      temperature?: number;
      system: string;
      messages: Array<{ role: "user"; content: ContentBlock[] }>;
    }): Promise<{
      content: Array<{ type: string; text?: string }>;
      stop_reason?: string | null;
    }>;
  };
}

let defaultClient: Anthropic | null = null;

// The transcript block is byte-identical across every chunk of one meeting,
// so it is marked cacheable and each call after the first reads it from
// cache instead of paying for it again.
export async function contextualiseChunks(
  parsed: ParsedTranscript,
  chunks: Chunk[],
  deps: { client?: ContextClient; concurrency?: number } = {},
): Promise<Array<string | null>> {
  const client = deps.client ?? (defaultClient ??= new Anthropic());
  const concurrency = deps.concurrency ?? 6;

  const transcript = parsed.utterances
    .map((u) => escapeText(`${u.speaker}: ${u.text}`))
    .join("\n");
  const held = parsed.heldAt ? parsed.heldAt.toISOString().slice(0, 10) : "unknown date";
  const transcriptBlock: ContentBlock = {
    type: "text",
    text: `Meeting: ${escapeText(parsed.title)} (${held})\n\n<transcript>\n${transcript}\n</transcript>`,
    cache_control: { type: "ephemeral" },
  };

  const contexts: Array<string | null> = new Array(chunks.length).fill(null);
  let next = 0;

  // Same stance as the embeddings client (ADR 012): if the API says slow
  // down or is overloaded, wait briefly and retry once, then give up.
  type CreateRequest = Parameters<ContextClient["messages"]["create"]>[0];
  async function createWithRetry(req: CreateRequest) {
    try {
      return await client.messages.create(req);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status !== 429 && status !== 529) throw err;
      await new Promise((r) => setTimeout(r, 3000 + Math.random() * 2000));
      return client.messages.create(req);
    }
  }

  async function worker(): Promise<void> {
    while (next < chunks.length) {
      const i = next++;
      try {
        const response = await createWithRetry({
          model: process.env.GENERATION_MODEL ?? "claude-haiku-4-5",
          max_tokens: 150,
          // Same note as the answer path: valid on Haiku 4.5, rejected by
          // newer model families, revisit on a config model swap.
          temperature: 0,
          system: SYSTEM,
          messages: [
            {
              role: "user",
              content: [
                transcriptBlock,
                {
                  type: "text",
                  text: `Here is the fragment:\n<fragment>\n${escapeText(chunks[i].content)}\n</fragment>\nWrite the one sentence of context for this fragment.`,
                },
              ],
            },
          ],
        });
        const text = response.content
          .map((block) => (block.type === "text" && "text" in block ? (block.text ?? "") : ""))
          .join("")
          .trim();
        contexts[i] = text || null;
      } catch (err) {
        // A chunk without context still works, it is just harder to find.
        // The failure is logged so a broken key or model cannot turn the
        // feature off silently.
        console.error(
          `context failed for chunk ${chunks[i].chunkIndex}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker()),
  );
  return contexts;
}
