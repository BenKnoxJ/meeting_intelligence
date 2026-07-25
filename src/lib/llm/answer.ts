import Anthropic from "@anthropic-ai/sdk";
import { searchChunks, type RetrievedChunk } from "../retrieval/search";
import { fetchRecords, type MeetingRecord } from "../retrieval/records";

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
- Answer using only the numbered sources and the meeting notes provided. Do not use outside knowledge.
- Cite the source number in square brackets immediately after each claim, like [2]. One number per bracket, and never any other form: no source tags, no attributes, no [notes]. The meeting notes are not numbered and are not cited.
- Think about what the sources mean. You can summarise, compare, weigh things up and reach a conclusion from them. Questions asking for a view, like whether a meeting went well or what stood out, are fair to answer that way as long as the facts behind the view are there.
- If the facts you would need are not in the sources or the notes, say you could not find it in the meetings. Do not guess and do not invent detail.
- The conversation history is only there to help you understand what the question refers to. Never answer from it, answer from the sources.\n- Never ask the user a clarifying question. Interpret the question using the conversation, and if it still cannot be answered from the sources, say you could not find it.
- Write in a friendly, plain tone: short paragraphs and simple lists, no headings, no em dashes, no preamble about the sources.`;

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

// The extracted record is model output over user transcripts, so it crosses
// the same trust boundary as the transcript itself and is escaped the same way.
function recordBlock(record: MeetingRecord): string {
  const date = record.heldAt ? DAY(new Date(record.heldAt)) : "unknown";
  const lines: string[] = [];
  if (record.summary) lines.push(`Summary: ${escapeText(record.summary)}`);
  for (const decision of record.decisions) lines.push(`Decision: ${escapeText(decision)}`);
  for (const action of record.actionItems) {
    const owner = action.owner ? `${escapeText(action.owner)}: ` : "";
    const due = action.due ? ` (due ${escapeText(action.due)})` : "";
    lines.push(`Action: ${owner}${escapeText(action.item)}${due}`);
  }
  if (!lines.length) return "";
  const attrs = `meeting="${escapeAttr(record.title)}" date="${escapeAttr(date)}"`;
  return `<notes ${attrs}>\n${lines.join("\n")}\n</notes>`;
}

function sourceBlock(chunk: RetrievedChunk, id: number): string {
  const date = chunk.heldAt ? DAY(new Date(chunk.heldAt)) : "unknown";
  const attrs = `id="${id}" meeting="${escapeAttr(chunk.meetingTitle)}" date="${escapeAttr(date)}" time="${clock(chunk.startSeconds)}-${clock(chunk.endSeconds)}" speakers="${escapeAttr(chunk.speakers.join(", "))}"`;
  return `<source ${attrs}>\n${escapeText(chunk.content)}\n</source>`;
}

// The model sees sources as <source id="1"> blocks, and under pressure it
// sometimes echoes that shape into the answer as [source id="1"], or cites
// the notes as [notes], neither of which the citation grammar knows. Repair
// what can be repaired and drop what cannot: a leaked source tag becomes the
// bare number the rule asked for, and a notes tag disappears, because notes
// are deliberately not citable. If the model ever quotes transcript prose
// that happens to contain these exact shapes, it gets rewritten too; that
// tradeoff is accepted, dropping is the safer failure mode.
export function sanitiseCitations(text: string): string {
  return text
    .replace(/\[source\s+id\s*=\s*"?(\d+)"?[^\]]*\]/gi, "[$1]")
    .replace(/\s*\[source[^\]]*\]/gi, "")
    .replace(/\s*\[notes\]/gi, "");
}

// Streamed text arrives in arbitrary slices, so a leaked token can be cut
// mid-bracket across two deltas. The filter holds back an unfinished bracket
// until it closes (or grows too long to be a token), sanitises what it
// releases, and flushes the remainder at the end of the stream.
export function createStreamSanitiser() {
  let carry = "";
  const HOLD_LIMIT = 40;
  return {
    push(text: string): string {
      const buffer = carry + text;
      const open = buffer.lastIndexOf("[");
      const unclosed = open !== -1 && buffer.indexOf("]", open) === -1;
      if (unclosed && buffer.length - open <= HOLD_LIMIT) {
        // Hold the whitespace before the bracket too: if the token turns out
        // to be one that gets dropped, its leading space must go with it.
        let start = open;
        while (start > 0 && /\s/.test(buffer[start - 1])) start--;
        carry = buffer.slice(start);
        return sanitiseCitations(buffer.slice(0, start));
      }
      carry = "";
      return sanitiseCitations(buffer);
    },
    flush(): string {
      const rest = sanitiseCitations(carry);
      carry = "";
      return rest;
    },
  };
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

interface ModelRequest {
  model: string;
  max_tokens: number;
  temperature?: number;
  system: string;
  messages: Array<{ role: "user"; content: string }>;
}

interface ModelResponse {
  content: Array<{ type: string; text?: string }>;
  stop_reason?: string | null;
  usage: { input_tokens: number; output_tokens: number };
}

// The subset of the SDK's stream we use: the deltas, then the finished
// message for citations, usage and the truncation flag.
export interface AnswerStream
  extends AsyncIterable<{ type: string; delta?: { type: string; text?: string } }> {
  finalMessage(): Promise<ModelResponse>;
}

export interface AnswerClient {
  messages: {
    create(req: ModelRequest): Promise<ModelResponse>;
    // Optional so existing non-streaming test doubles still satisfy the type.
    stream?(req: ModelRequest, opts?: { signal?: AbortSignal }): AnswerStream;
  };
}

export type AnswerEvent = { type: "text"; text: string } | { type: "done"; answer: Answer };

let defaultClient: Anthropic | null = null;

const EMPTY_RETRIEVAL: Answer = {
  answer: REFUSAL,
  citations: [],
  retrieved: [],
  usage: { inputTokens: 0, outputTokens: 0 },
  truncated: false,
};

interface AnswerDeps {
  search?: typeof searchChunks;
  records?: typeof fetchRecords;
  client?: AnswerClient;
  now?: () => Date;
}

// Everything both the streaming and non-streaming paths do before the model
// call. Shared so the two cannot drift apart on escaping or the prompt shape.
async function prepare(
  question: string,
  opts: { meetingId?: number; history?: HistoryTurn[] },
  deps: AnswerDeps,
): Promise<{ chunks: RetrievedChunk[]; system: string; content: string } | null> {
  const search = deps.search ?? searchChunks;
  // A follow-up like "who owns that?" has no searchable words of its own,
  // so the previous question rides along into retrieval.
  const lastQuestion = opts.history?.at(-1)?.question;
  const searchQuery = lastQuestion ? `${lastQuestion}\n${question}` : question;
  const chunks = await search(searchQuery, { meetingId: opts.meetingId });

  // Rank-based retrieval returns candidates whenever the database has any,
  // so this guard fires only on an empty corpus or an over-narrow filter.
  // Off-topic refusal is carried by the rules above plus the model itself.
  if (!chunks.length) return null;

  const sources = chunks.map((chunk, i) => sourceBlock(chunk, i + 1)).join("\n");

  // Retrieval returns fragments. The notes say what each meeting was about,
  // which is what a question like "what happened here" actually needs. A
  // failed lookup costs the notes, not the answer.
  const records = await (deps.records ?? fetchRecords)([
    ...new Set(chunks.map((chunk) => chunk.meetingId)),
  ]).catch((err) => {
    // Degrading to no notes is deliberate, but silently is not: a broken
    // query would otherwise turn the feature off permanently with no signal.
    console.error("meeting notes lookup failed:", err);
    return [] as MeetingRecord[];
  });
  const notes = records
    .map(recordBlock)
    .filter(Boolean)
    .join("\n");

  // Recent turns give follow-up questions their referents; the rules keep
  // answers grounded in the sources regardless.
  const history = (opts.history ?? [])
    .slice(-3)
    .map((t) => `User asked: ${escapeText(t.question)}\nYou answered: ${escapeText(t.answer)}`)
    .join("\n");
  const conversation = history ? `Conversation so far:\n${history}\n\n` : "";
  const today = DAY((deps.now ?? (() => new Date()))());

  return {
    chunks,
    system: `You answer questions about the user's meetings. Today is ${today}.\n\n${RULES}`,
    // The question and history are escaped like source text, so neither can
    // forge or close a source block.
    content: `${conversation}${notes ? `${notes}\n\n` : ""}${sources}\n\nQuestion: ${escapeText(question)}`,
  };
}

export async function answerQuestion(
  question: string,
  opts: { meetingId?: number; history?: HistoryTurn[] } = {},
  deps: AnswerDeps = {},
): Promise<Answer> {
  const prepared = await prepare(question, opts, deps);
  if (!prepared) return EMPTY_RETRIEVAL;
  const { chunks, system, content } = prepared;

  const client = deps.client ?? (defaultClient ??= new Anthropic());

  const response = await client.messages.create({
    model: process.env.GENERATION_MODEL ?? "claude-haiku-4-5",
    max_tokens: 1000,
    // Valid on Haiku 4.5; newer model families reject the temperature
    // parameter, so a config-driven model swap must revisit this line.
    temperature: 0,
    system,
    messages: [{ role: "user", content }],
  });

  const answer = sanitiseCitations(
    response.content
      .map((block) => (block.type === "text" && "text" in block ? (block.text ?? "") : ""))
      .join(""),
  );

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

// Same answer as answerQuestion, delivered as it is written. Citations can
// only be worked out once the text is finished, so they ride in the final
// event rather than arriving with the words they belong to.
export async function* streamAnswer(
  question: string,
  opts: { meetingId?: number; history?: HistoryTurn[]; signal?: AbortSignal } = {},
  deps: AnswerDeps = {},
): AsyncGenerator<AnswerEvent> {
  const prepared = await prepare(question, opts, deps);
  if (!prepared) {
    yield { type: "text", text: REFUSAL };
    yield { type: "done", answer: EMPTY_RETRIEVAL };
    return;
  }
  const { chunks, system, content } = prepared;

  const client = deps.client ?? (defaultClient ??= new Anthropic());
  if (!client.messages.stream) throw new Error("this client cannot stream");

  // A reader that goes away takes the model call with it, so an abandoned
  // question stops costing tokens the moment nobody is listening.
  const stream = client.messages.stream(
    {
      model: process.env.GENERATION_MODEL ?? "claude-haiku-4-5",
      max_tokens: 1000,
      temperature: 0,
      system,
      messages: [{ role: "user", content }],
    },
    { signal: opts.signal },
  );

  let answer = "";
  const sanitiser = createStreamSanitiser();
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
      const text = sanitiser.push(event.delta.text ?? "");
      if (!text) continue;
      answer += text;
      yield { type: "text", text };
    }
  }
  const tail = sanitiser.flush();
  if (tail) {
    answer += tail;
    yield { type: "text", text: tail };
  }

  const final = await stream.finalMessage();
  yield {
    type: "done",
    answer: {
      answer,
      citations: extractCitations(answer, chunks),
      retrieved: chunks,
      usage: {
        inputTokens: final.usage.input_tokens,
        outputTokens: final.usage.output_tokens,
      },
      truncated: final.stop_reason === "max_tokens",
    },
  };
}
