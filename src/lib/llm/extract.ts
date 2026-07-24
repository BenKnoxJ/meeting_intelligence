import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { ParsedTranscript } from "../transcript/parse";

export interface ActionItem {
  owner: string;
  item: string;
  due: string | null;
}

export interface MeetingRecord {
  summary: string;
  decisions: string[];
  actionItems: ActionItem[];
}

export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionError";
  }
}

export interface ExtractClient {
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

const SYSTEM = `You extract a structured record from a meeting transcript.

Rules:
- Record only what was actually said in the transcript. Never invent or infer beyond it.
- A meeting with no decisions or no action items gets empty lists. That is a correct answer.
- Reply with ONLY a JSON object, no other text, in exactly this shape:
{"summary": "two to three plain sentences", "decisions": ["one line per decision"], "action_items": [{"owner": "name", "item": "what they will do", "due": "when, as said in the meeting, or null"}]}`;

// Same boundary discipline as the answer path: transcript text cannot read
// as prompt scaffolding.
const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const recordSchema = z.object({
  summary: z.string().trim().min(1),
  decisions: z.array(z.string().trim().min(1)),
  action_items: z.array(
    z.object({
      owner: z.string().trim().min(1),
      item: z.string().trim().min(1),
      due: z.string().nullable(),
    }),
  ),
});

let defaultClient: Anthropic | null = null;

export async function extractMeetingRecord(
  parsed: ParsedTranscript,
  deps: { client?: ExtractClient } = {},
): Promise<MeetingRecord> {
  const client = deps.client ?? (defaultClient ??= new Anthropic());

  const transcript = parsed.utterances
    .map((u) => escapeText(`${u.speaker}: ${u.text}`))
    .join("\n");
  const held = parsed.heldAt ? parsed.heldAt.toISOString().slice(0, 10) : "unknown date";

  const response = await client.messages.create({
    model: process.env.GENERATION_MODEL ?? "claude-haiku-4-5",
    max_tokens: 2500,
    // Same note as the answer path: valid on Haiku 4.5, rejected by newer
    // model families — revisit on a config model swap.
    temperature: 0,
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `Meeting: ${escapeText(parsed.title)} (${held})\n\n<transcript>\n${transcript}\n</transcript>`,
      },
    ],
  });

  if (response.stop_reason === "max_tokens") {
    throw new ExtractionError("the record was cut off by the output cap, so it was not stored");
  }
  const text = response.content
    .map((block) => (block.type === "text" && "text" in block ? (block.text ?? "") : ""))
    .join("")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ExtractionError("the model did not return JSON");
  }
  const result = recordSchema.safeParse(data);
  if (!result.success) {
    throw new ExtractionError(`the record had the wrong shape: ${result.error.issues[0]?.message}`);
  }
  return {
    summary: result.data.summary,
    decisions: result.data.decisions,
    actionItems: result.data.action_items,
  };
}
