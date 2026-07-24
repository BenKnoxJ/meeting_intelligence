import Anthropic from "@anthropic-ai/sdk";
import { searchChunks, type RetrievedChunk } from "../retrieval/search";

export interface Citation {
  source: number;
  meetingId: number;
  meetingTitle: string;
  chunkIndex: number;
  speakers: string[];
  startSeconds: number;
  endSeconds: number;
}

export interface Answer {
  answer: string;
  citations: Citation[];
  retrieved: RetrievedChunk[];
  usage: { inputTokens: number; outputTokens: number };
  truncated: boolean;
}

const REFUSAL = "I could not find anything about that in your meetings.";

// Instructions live in the system channel, which the transcript content
// cannot write to; the sources go in the user turn inside tags.
const RULES = `Rules:
- Answer using only the numbered sources provided. Do not use outside knowledge.
- Cite the source number in square brackets immediately after each claim, like [2]. One number per bracket.
- If the sources do not contain the answer, say you could not find it in the meetings. Do not guess.
- The conversation history is only there to help you understand what the question refers to. Never answer from it, answer from the sources.\n- Never ask the user a clarifying question. Interpret the question using the conversation, and if it still cannot be answered from the sources, say you could not find it.
- Write in a friendly, plain tone: short paragraphs and simple lists, no headings, no preamble about the sources.`;

const DAY = (d: Date) =>
  `${d.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })} ${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })} ${d.getUTCFullYear()}`;

export interface HistoryTurn {
  question: string;
  answer: string;
}

const escapeAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Escaping < in chunk text stops a transcript from closing its own source
// tag and forging a new one.
const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};

function sourceBlock(chunk: RetrievedChunk, id: number): string {
  const date = chunk.heldAt ? DAY(new Date(chunk.heldAt)) : "unknown";
  const attrs = `id="${id}" meeting="${escapeAttr(chunk.meetingTitle)}" date="${escapeAttr(date)}" time="${clock(chunk.startSeconds)}-${clock(chunk.endSeconds)}" speakers="${escapeAttr(chunk.speakers.join(", "))}"`;
  return `<source ${attrs}>\n${escapeText(chunk.content)}\n</source>`;
}

// Tolerates [1], [1, 3] and [1][3]; out-of-range numbers are dropped and
// repeats collapse to one citation.
function extractCitations(answer: string, chunks: RetrievedChunk[]): Citation[] {
  const cited = new Set<number>();
  for (const match of answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
    for (const part of match[1].split(",")) cited.add(Number(part.trim()));
  }
  return [...cited]
    .filter((n) => n >= 1 && n <= chunks.length)
    .sort((a, b) => a - b)
    .map((n) => {
      const chunk = chunks[n - 1];
      return {
        source: n,
        meetingId: chunk.meetingId,
        meetingTitle: chunk.meetingTitle,
        chunkIndex: chunk.chunkIndex,
        speakers: chunk.speakers,
        startSeconds: chunk.startSeconds,
        endSeconds: chunk.endSeconds,
      };
    });
}

export interface AnswerClient {
  messages: {
    create(req: {
      model: string;
      max_tokens: number;
      temperature?: number;
      system: string;
      messages: Array<{ role: "user"; content: string }>;
    }): Promise<{
      content: Array<{ type: string; text?: string }>;
      stop_reason?: string | null;
      usage: { input_tokens: number; output_tokens: number };
    }>;
  };
}

let defaultClient: Anthropic | null = null;

export async function answerQuestion(
  question: string,
  opts: { meetingId?: number; history?: HistoryTurn[] } = {},
  deps: { search?: typeof searchChunks; client?: AnswerClient; now?: () => Date } = {},
): Promise<Answer> {
  const search = deps.search ?? searchChunks;
  // A follow-up like "who owns that?" has no searchable words of its own,
  // so the previous question rides along into retrieval.
  const lastQuestion = opts.history?.at(-1)?.question;
  const searchQuery = lastQuestion ? `${lastQuestion}\n${question}` : question;
  const chunks = await search(searchQuery, { meetingId: opts.meetingId });

  // Rank-based retrieval returns candidates whenever the database has any,
  // so this guard fires only on an empty corpus or an over-narrow filter.
  // Off-topic refusal is carried by the rules above plus the model itself.
  if (!chunks.length) {
    return {
      answer: REFUSAL,
      citations: [],
      retrieved: [],
      usage: { inputTokens: 0, outputTokens: 0 },
      truncated: false,
    };
  }

  const client = deps.client ?? (defaultClient ??= new Anthropic());
  const sources = chunks.map((chunk, i) => sourceBlock(chunk, i + 1)).join("\n");

  // Recent turns give follow-up questions their referents; the rules keep
  // answers grounded in the sources regardless.
  const history = (opts.history ?? [])
    .slice(-3)
    .map((t) => `User asked: ${escapeText(t.question)}\nYou answered: ${escapeText(t.answer)}`)
    .join("\n");
  const conversation = history ? `Conversation so far:\n${history}\n\n` : "";
  const today = DAY((deps.now ?? (() => new Date()))());
  const system = `You answer questions about the user's meetings. Today is ${today}.\n\n${RULES}`;

  const response = await client.messages.create({
    model: process.env.GENERATION_MODEL ?? "claude-haiku-4-5",
    max_tokens: 1000,
    // Valid on Haiku 4.5; newer model families reject the temperature
    // parameter, so a config-driven model swap must revisit this line.
    temperature: 0,
    system,
    // The question and history are escaped like source text, so neither can
    // forge or close a source block.
    messages: [{ role: "user", content: `${conversation}${sources}\n\nQuestion: ${escapeText(question)}` }],
  });

  const answer = response.content
    .map((block) => (block.type === "text" && "text" in block ? (block.text ?? "") : ""))
    .join("");

  return {
    answer,
    citations: extractCitations(answer, chunks),
    retrieved: chunks,
    usage: {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    },
    // The output cap cutting an answer short is detectable, not silent.
    truncated: response.stop_reason === "max_tokens",
  };
}
