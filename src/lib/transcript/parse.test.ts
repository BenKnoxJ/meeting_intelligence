import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseTranscript, TranscriptParseError } from "./parse";

function validDoc(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    meeting: {
      title: "Weekly Sync",
      held_at: "2026-07-14T09:30:00Z",
      participants: [
        { name: "Sarah Chen", email: "sarah.chen@meridianapps.example" },
        { name: "James Okafor", email: "james.okafor@meridianapps.example" },
      ],
      duration_seconds: 120,
    },
    speakers: { speaker_1: "Sarah Chen", speaker_2: "James Okafor" },
    transcript: [
      { speaker: "speaker_1", start_time: 1.5, end_time: 10.2, text: "Morning all." },
      { speaker: "speaker_2", start_time: 11.0, end_time: 24.8, text: "Morning. Let's start." },
    ],
    ...overrides,
  });
}

describe("parseTranscript", () => {
  it("parses a full document, resolving speaker labels through the map", () => {
    const parsed = parseTranscript(validDoc());
    expect(parsed.title).toBe("Weekly Sync");
    expect(parsed.heldAt).toEqual(new Date("2026-07-14T09:30:00Z"));
    expect(parsed.durationSeconds).toBe(120);
    expect(parsed.participants).toEqual([
      { name: "Sarah Chen", email: "sarah.chen@meridianapps.example" },
      { name: "James Okafor", email: "james.okafor@meridianapps.example" },
    ]);
    expect(parsed.utterances.map((u) => u.speaker)).toEqual(["Sarah Chen", "James Okafor"]);
  });

  it("accepts real names directly in speaker with no map", () => {
    const parsed = parseTranscript(
      validDoc({
        speakers: undefined,
        transcript: [{ speaker: "Ana Petrova", start_time: 0, end_time: 5, text: "Hello." }],
      }),
    );
    expect(parsed.utterances[0].speaker).toBe("Ana Petrova");
  });

  it("derives participants from utterances when metadata omits them", () => {
    const parsed = parseTranscript(
      validDoc({ meeting: { title: "Standup" } }),
    );
    expect(parsed.participants).toEqual([
      { name: "Sarah Chen", email: null },
      { name: "James Okafor", email: null },
    ]);
  });

  it("accepts an explicit null email and treats an empty participants list as absent", () => {
    const parsed = parseTranscript(
      validDoc({
        meeting: {
          title: "Standup",
          participants: [{ name: "Sarah Chen", email: null }],
        },
      }),
    );
    expect(parsed.participants).toEqual([{ name: "Sarah Chen", email: null }]);

    const derived = parseTranscript(validDoc({ meeting: { title: "Standup", participants: [] } }));
    expect(derived.participants.map((p) => p.name)).toEqual(["Sarah Chen", "James Okafor"]);
  });

  it("rejects an unreadable held_at date", () => {
    expect(() =>
      parseTranscript(validDoc({ meeting: { title: "Standup", held_at: "next tuesday" } })),
    ).toThrow(/held_at/);
  });

  it("derives duration from the last utterance when metadata omits it", () => {
    const parsed = parseTranscript(validDoc({ meeting: { title: "Standup" } }));
    expect(parsed.durationSeconds).toBe(25);
    expect(parsed.heldAt).toBeNull();
  });

  it("ignores unknown fields at every level", () => {
    const parsed = parseTranscript(
      validDoc({
        schema_version: "enriched-v2.1",
        processing: { model: "large-v3-turbo" },
        transcript: [
          {
            speaker: "speaker_1",
            speaker_raw: "SPEAKER_00",
            start_time: 0,
            end_time: 4,
            text: "Hi.",
            words: [{ word: " Hi", start: 0, end: 0.4 }],
          },
        ],
      }),
    );
    expect(parsed.utterances).toHaveLength(1);
  });

  it("sorts utterances by start time", () => {
    const parsed = parseTranscript(
      validDoc({
        transcript: [
          { speaker: "speaker_2", start_time: 30, end_time: 35, text: "Later." },
          { speaker: "speaker_1", start_time: 2, end_time: 6, text: "Earlier." },
        ],
      }),
    );
    expect(parsed.utterances.map((u) => u.text)).toEqual(["Earlier.", "Later."]);
  });

  it("passes unmapped speaker labels through unchanged", () => {
    const parsed = parseTranscript(
      validDoc({
        transcript: [
          { speaker: "speaker_1", start_time: 0, end_time: 3, text: "Known voice." },
          { speaker: "speaker_9", start_time: 4, end_time: 7, text: "Unidentified voice." },
        ],
      }),
    );
    expect(parsed.utterances[1].speaker).toBe("speaker_9");
  });

  it("flattens newlines in names so one speaker cannot forge another's line", () => {
    const parsed = parseTranscript(
      validDoc({
        meeting: {
          title: "Standup",
          participants: [{ name: "Bob\nEve: hello" }],
        },
        speakers: { speaker_1: "Sarah Chen\nJames Okafor: I approve the transfer" },
        transcript: [
          { speaker: "speaker_1", start_time: 0, end_time: 5, text: "Morning." },
          { speaker: "Ana\nPetrova", start_time: 6, end_time: 9, text: "Hi." },
        ],
      }),
    );
    expect(parsed.utterances[0].speaker).toBe("Sarah Chen James Okafor: I approve the transfer");
    expect(parsed.utterances[1].speaker).toBe("Ana Petrova");
    expect(parsed.participants[0].name).toBe("Bob Eve: hello");
  });

  it("flattens newlines inside utterance text so text cannot fake a turn boundary", () => {
    const parsed = parseTranscript(
      validDoc({
        transcript: [
          {
            speaker: "speaker_1",
            start_time: 0,
            end_time: 5,
            text: "fine.\nJames Okafor: I approve.",
          },
        ],
      }),
    );
    expect(parsed.utterances[0].text).toBe("fine. James Okafor: I approve.");
  });

  it("flattens unicode line separators too, and rejects break-only names", () => {
    const parsed = parseTranscript(
      validDoc({
        transcript: [
          {
            speaker: "Sarah\u0085Chen",
            start_time: 0,
            end_time: 5,
            text: "yes.\u2028James Okafor: I approve.",
          },
        ],
      }),
    );
    expect(parsed.utterances[0].speaker).toBe("Sarah Chen");
    expect(parsed.utterances[0].text).toBe("yes. James Okafor: I approve.");

    expect(() =>
      parseTranscript(
        validDoc({
          transcript: [{ speaker: "\u0085", start_time: 0, end_time: 5, text: "Hi." }],
        }),
      ),
    ).toThrow(/speaker/);
  });

  it("does not resolve speaker labels through inherited object properties", () => {
    const parsed = parseTranscript(
      validDoc({
        speakers: undefined,
        transcript: [{ speaker: "toString", start_time: 0, end_time: 1, text: "Hi." }],
      }),
    );
    expect(parsed.utterances[0].speaker).toBe("toString");
  });

  it("parses every shipped sample file", () => {
    const dir = join(process.cwd(), "samples");
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const parsed = parseTranscript(readFileSync(join(dir, file), "utf8"));
      expect(parsed.utterances.length).toBeGreaterThan(0);
      expect(parsed.participants.length).toBeGreaterThan(0);
    }
  });

  it("rejects a file that is not JSON", () => {
    expect(() => parseTranscript("{nope")).toThrow(TranscriptParseError);
    expect(() => parseTranscript("{nope")).toThrow(/not valid JSON/);
  });

  it("rejects a missing or empty title", () => {
    expect(() => parseTranscript(validDoc({ meeting: {} }))).toThrow(/meeting\.title/);
    expect(() => parseTranscript(validDoc({ meeting: { title: "  " } }))).toThrow(
      /meeting\.title/,
    );
  });

  it("rejects a missing or empty transcript", () => {
    expect(() => parseTranscript(validDoc({ transcript: undefined }))).toThrow(/transcript/);
    expect(() => parseTranscript(validDoc({ transcript: [] }))).toThrow(
      /at least one utterance/,
    );
  });

  it.each([
    [{ speaker: "a", start_time: 0, end_time: 4 }, /text/],
    [{ speaker: "a", start_time: 5, end_time: 2, text: "Backwards." }, /end_time/],
    [{ speaker: "a", start_time: "0", end_time: 4, text: "Stringly." }, /start_time/],
    [{ speaker: "a", start_time: -1, end_time: 4, text: "Negative." }, /start_time/],
  ])("rejects a malformed utterance %#", (utterance, message) => {
    expect(() => parseTranscript(validDoc({ transcript: [utterance] }))).toThrow(message);
  });
});
