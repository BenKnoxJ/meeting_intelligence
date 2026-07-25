import { z } from "zod";

export interface Participant {
  name: string;
  email: string | null;
}

export interface Utterance {
  speaker: string;
  startTime: number;
  endTime: number;
  text: string;
}

export interface ParsedTranscript {
  title: string;
  heldAt: Date | null;
  participants: Participant[];
  durationSeconds: number;
  utterances: Utterance[];
}

export class TranscriptParseError extends Error {
  constructor(public readonly issues: string[]) {
    super(issues.join("; "));
    this.name = "TranscriptParseError";
  }
}

// Chunks render one turn per line as "Name: text", so a line break smuggled
// into a name or text could forge a line that reads as another speaker's
// turn. Every Unicode line separator (not just \r\n) is flattened here at
// the boundary, and the non-empty check runs after cleaning so a value made
// only of breaks is rejected rather than becoming an invisible name.
const lineBreaks = /\s*[\r\n\u000B\u000C\u0085\u2028\u2029]+\s*/g;
const nameSchema = z
  .string()
  .transform((s) => s.replace(lineBreaks, " ").replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1));
const textSchema = z
  .string()
  .transform((s) => s.replace(lineBreaks, " ").trim())
  .pipe(z.string().min(1));

const utteranceSchema = z
  .object({
    speaker: nameSchema,
    start_time: z.number().finite().nonnegative().max(604800, "beyond a week-long meeting"),
    end_time: z.number().finite().nonnegative().max(604800, "beyond a week-long meeting"),
    text: textSchema,
  })
  .refine((u) => u.end_time >= u.start_time, {
    message: "end_time must not be before start_time",
    path: ["end_time"],
  });

// Unknown fields are deliberately ignored (zod strips them), so raw
// transcription-pipeline output with extra metadata ingests unmodified.
const documentSchema = z.object({
  meeting: z.object({
    title: z.string().trim().min(1),
    held_at: z
      .string()
      .refine((s) => !Number.isNaN(Date.parse(s)), "must be a valid date time")
      .optional(),
    participants: z
      .array(z.object({ name: nameSchema, email: z.email().nullable().optional() }))
      .optional(),
    duration_seconds: z.number().int().positive().max(604800).optional(),
  }),
  speakers: z.record(z.string(), nameSchema).optional(),
  transcript: z.array(utteranceSchema).min(1, "must contain at least one utterance"),
});

export function parseTranscript(raw: string): ParsedTranscript {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new TranscriptParseError(["file is not valid JSON"]);
  }

  const result = documentSchema.safeParse(data);
  if (!result.success) {
    throw new TranscriptParseError(
      result.error.issues.map((i) => `${i.path.join(".") || "document"}: ${i.message}`),
    );
  }
  const doc = result.data;

  // Speaker labels from a diarized source (speaker_1, speaker_2) resolve via
  // the optional map; labels without an entry (or real names from a platform
  // export) pass through as-is.
  const names = doc.speakers ?? {};
  const utterances: Utterance[] = doc.transcript
    .map((u) => ({
      // hasOwn, not plain lookup: a speaker literally named "toString" must
      // not resolve to Object.prototype internals.
      speaker: Object.hasOwn(names, u.speaker) ? names[u.speaker] : u.speaker,
      startTime: u.start_time,
      endTime: u.end_time,
      text: u.text,
    }))
    .sort((a, b) => a.startTime - b.startTime);

  // An absent OR empty participants list falls back to deriving attendees
  // from who actually spoke.
  const listed = doc.meeting.participants ?? [];
  const participants: Participant[] = listed.length
    ? listed.map((p) => ({ name: p.name, email: p.email ?? null }))
    : [...new Set(utterances.map((u) => u.speaker))].map((name) => ({ name, email: null }));

  return {
    title: doc.meeting.title,
    heldAt: doc.meeting.held_at ? new Date(doc.meeting.held_at) : null,
    participants,
    durationSeconds:
      doc.meeting.duration_seconds ??
      Math.ceil(utterances.reduce((max, u) => (u.endTime > max ? u.endTime : max), 0)),
    utterances,
  };
}
