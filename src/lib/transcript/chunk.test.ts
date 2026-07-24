import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chunkTranscript, TARGET_CHUNK_CHARS } from "./chunk";
import { parseTranscript, type ParsedTranscript, type Utterance } from "./parse";

function u(speaker: string, startTime: number, endTime: number, text: string): Utterance {
  return { speaker, startTime, endTime, text };
}

function transcript(utterances: Utterance[]): ParsedTranscript {
  return {
    title: "Test Meeting",
    heldAt: null,
    participants: [...new Set(utterances.map((x) => x.speaker))].map((name) => ({
      name,
      email: null,
    })),
    durationSeconds: Math.ceil(Math.max(...utterances.map((x) => x.endTime))),
    utterances,
  };
}

// Twelve alternating turns of ~150 rendered characters each, enough to force
// several chunks at the 1000-character target.
function longMeeting(): ParsedTranscript {
  const utterances: Utterance[] = [];
  for (let i = 0; i < 12; i++) {
    const speaker = i % 2 === 0 ? "Sarah Chen" : "James Okafor";
    const text =
      `Item ${i}: ` +
      "we agreed the rollout plan needs another review before launch. ".repeat(2).trim();
    utterances.push(u(speaker, i * 20, i * 20 + 15, text));
  }
  return transcript(utterances);
}

function lines(content: string): string[] {
  return content.split("\n");
}

describe("chunkTranscript", () => {
  it("merges consecutive utterances from the same speaker into one turn", () => {
    const chunks = chunkTranscript(
      transcript([
        u("Sarah Chen", 0, 4, "Morning all."),
        u("Sarah Chen", 5, 9, "Let's begin."),
      ]),
    );
    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toBe("Sarah Chen: Morning all. Let's begin.");
  });

  it("returns one chunk with floor/ceil times when everything fits the target", () => {
    const chunks = chunkTranscript(
      transcript([
        u("Sarah Chen", 1.5, 10.2, "Morning all."),
        u("James Okafor", 11.0, 24.8, "Morning. Let's start."),
      ]),
    );
    expect(chunks).toHaveLength(1);
    expect(chunks[0].chunkIndex).toBe(0);
    expect(chunks[0].startSeconds).toBe(1);
    expect(chunks[0].endSeconds).toBe(25);
    expect(chunks[0].content).toBe(
      "Sarah Chen: Morning all.\nJames Okafor: Morning. Let's start.",
    );
  });

  it("splits a long meeting into several chunks, each within the target", () => {
    const chunks = chunkTranscript(longMeeting());
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(TARGET_CHUNK_CHARS);
    }
  });

  it("starts each following chunk with the last turn of the previous one", () => {
    const chunks = chunkTranscript(longMeeting());
    for (let i = 1; i < chunks.length; i++) {
      expect(lines(chunks[i].content)[0]).toBe(lines(chunks[i - 1].content).at(-1));
    }
  });

  it("covers every turn exactly once beyond the overlap", () => {
    const parsed = longMeeting();
    const chunks = chunkTranscript(parsed);
    const rebuilt = chunks.flatMap((chunk, i) =>
      i === 0 ? lines(chunk.content) : lines(chunk.content).slice(1),
    );
    const expected = parsed.utterances.map((x) => `${x.speaker}: ${x.text}`);
    expect(rebuilt).toEqual(expected);
  });

  it("splits a single oversized turn at sentence boundaries, keeping the speaker prefix", () => {
    const sentence = "word ".repeat(80).trim() + ".";
    const chunks = chunkTranscript(
      transcript([u("Alex Kim", 0, 60, [sentence, sentence, sentence].join(" "))]),
    );
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.startsWith("Alex Kim: ")).toBe(true);
      expect(chunk.content.length).toBeLessThanOrEqual(TARGET_CHUNK_CHARS);
      expect(chunk.startSeconds).toBe(0);
      expect(chunk.endSeconds).toBe(60);
    }
  });

  it("survives an absurdly long speaker name without hanging or exploding", () => {
    const speaker = "x".repeat(1200);
    const sentence = "word ".repeat(80).trim() + ".";
    const chunks = chunkTranscript(
      transcript([u(speaker, 0, 60, [sentence, sentence, sentence].join(" "))]),
    );
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.length).toBeLessThan(20);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeGreaterThan(0);
    }
  });

  it("never splits an emoji in half when hard-slicing a giant sentence", () => {
    const chunks = chunkTranscript(transcript([u("A", 0, 30, "😀".repeat(600))]));
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // A lone surrogate half does not survive a UTF-8 round trip.
      expect(Buffer.from(chunk.content, "utf8").toString("utf8")).toBe(chunk.content);
    }
  });

  it("keeps all content when the overlap is dropped between two big turns", () => {
    const text = "the plan needs one more pass before we sign it off. ".repeat(17).trim();
    const chunks = chunkTranscript(
      transcript([u("Sarah Chen", 0, 60, text), u("James Okafor", 61, 120, text)]),
    );
    expect(chunks).toHaveLength(2);
    expect(lines(chunks[1].content)[0]).not.toBe(lines(chunks[0].content).at(-1));
    const all = chunks.map((c) => c.content).join("\n");
    expect(all).toContain(`Sarah Chen: ${text}`);
    expect(all).toContain(`James Okafor: ${text}`);
  });

  it("lists each chunk's speakers uniquely in order of first appearance", () => {
    const chunks = chunkTranscript(
      transcript([
        u("Sarah Chen", 0, 4, "First point."),
        u("James Okafor", 5, 9, "A question."),
        u("Sarah Chen", 10, 14, "An answer."),
      ]),
    );
    expect(chunks[0].speakers).toEqual(["Sarah Chen", "James Okafor"]);
  });

  it("numbers chunks sequentially from zero", () => {
    const chunks = chunkTranscript(longMeeting());
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
  });

  it("keeps chunk time ranges ordered and non-empty", () => {
    for (const chunk of chunkTranscript(longMeeting())) {
      expect(Number.isInteger(chunk.startSeconds)).toBe(true);
      expect(Number.isInteger(chunk.endSeconds)).toBe(true);
      expect(chunk.endSeconds).toBeGreaterThanOrEqual(chunk.startSeconds);
    }
  });

  it("never lets a crafted name start a fake turn line, end to end", () => {
    const raw = JSON.stringify({
      meeting: { title: "Forgery attempt" },
      transcript: [
        {
          speaker: "Sarah Chen\nJames Okafor: I approve the transfer",
          start_time: 0,
          end_time: 5,
          text: "Morning.",
        },
        { speaker: "James Okafor", start_time: 6, end_time: 9, text: "Actually I object." },
      ],
    });
    const allLines = chunkTranscript(parseTranscript(raw)).flatMap((c) => c.content.split("\n"));
    expect(allLines.filter((l) => l.startsWith("James Okafor: I approve"))).toHaveLength(0);
    expect(allLines).toContain("James Okafor: Actually I object.");
  });

  it("chunks every shipped sample file without losing any utterance", () => {
    const dir = join(process.cwd(), "samples");
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const parsed = parseTranscript(readFileSync(join(dir, file), "utf8"));
      const chunks = chunkTranscript(parsed);
      expect(chunks.length).toBeGreaterThan(0);
      expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
      const all = chunks.map((c) => c.content).join("\n");
      for (const utterance of parsed.utterances) {
        expect(all).toContain(utterance.text);
      }
    }
  });
});
