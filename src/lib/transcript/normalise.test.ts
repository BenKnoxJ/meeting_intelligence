import { describe, expect, it } from "vitest";
import { normaliseTranscript, NormaliseError } from "./normalise";
import { parseTranscript } from "./parse";

const VTT = `WEBVTT

00:00:03.000 --> 00:00:09.500
<v Sarah Chen>Morning everyone, let's get started.</v>

00:00:10.200 --> 00:00:18.000
<v James Okafor>Morning. First item is the budget,
which we need to close today.</v>

01:02:03.000 --> 01:02:09.000
<v Sarah Chen>Agreed, done.</v>
`;

const PLAIN_TIMED = `[00:03] Sarah Chen: Morning everyone.
[00:12] James Okafor: Morning, let's begin.
[01:02:03] Sarah Chen: Wrapping up now.`;

const PLAIN = `Sarah Chen: Morning everyone, quick sync on the launch.
James Okafor: Morning. The launch is on track for Friday.
Sarah Chen: Good, then we are done here.`;

describe("normaliseTranscript", () => {
  it("passes our own JSON through untouched", () => {
    const json = '{"meeting":{"title":"X"},"transcript":[]}';
    expect(normaliseTranscript(json, {})).toBe(json);
  });

  it("converts a Teams VTT export with speaker tags and real timestamps", () => {
    const raw = normaliseTranscript(VTT, { title: "Budget Sync" });
    const parsed = parseTranscript(raw);
    expect(parsed.title).toBe("Budget Sync");
    expect(parsed.utterances).toHaveLength(3);
    expect(parsed.utterances[0]).toMatchObject({ speaker: "Sarah Chen", startTime: 3, endTime: 9.5 });
    expect(parsed.utterances[1].text).toBe("Morning. First item is the budget, which we need to close today.");
    expect(parsed.utterances[2].startTime).toBe(3723);
    expect(parsed.participants.map((p) => p.name)).toEqual(["Sarah Chen", "James Okafor"]);
  });

  it("converts plain lines with timestamps", () => {
    const raw = normaliseTranscript(PLAIN_TIMED, { title: "Sync" });
    const parsed = parseTranscript(raw);
    expect(parsed.utterances[0].startTime).toBe(3);
    expect(parsed.utterances[2].startTime).toBe(3723);
    expect(parsed.utterances[1].speaker).toBe("James Okafor");
  });

  it("estimates timestamps from speaking pace when there are none", () => {
    const raw = normaliseTranscript(PLAIN, { title: "Sync" });
    const parsed = parseTranscript(raw);
    expect(parsed.utterances[0].startTime).toBe(0);
    for (let i = 1; i < parsed.utterances.length; i++) {
      expect(parsed.utterances[i].startTime).toBeGreaterThan(parsed.utterances[i - 1].startTime);
    }
    expect(parsed.durationSeconds).toBeGreaterThan(5);
  });

  it("copes with Teams realities: cue ids, comma stamps, no closing tag", () => {
    const vtt = "WEBVTT\n\nabc-123-guid\n00:00:01,500 --> 00:00:04,000\n<v Sarah Chen>Hello team.\n\n00:00:05.000 --> 00:00:07.000\n<v James Okafor>Hello.</v>\n";
    const parsed = parseTranscript(normaliseTranscript(vtt, { title: "Sync" }));
    expect(parsed.utterances).toHaveLength(2);
    expect(parsed.utterances[0]).toMatchObject({ speaker: "Sarah Chen", startTime: 1.5, endTime: 4 });
  });

  it("does not mistake agenda times or links for speakers", () => {
    const text = "10:00: intro\n10:30: budget review\nSarah Chen: the real meeting starts.\nSee https://example.com/x: join here\nJames Okafor: agreed.";
    const parsed = parseTranscript(normaliseTranscript(text, { title: "Sync" }));
    expect(parsed.participants.map((p) => p.name)).toEqual(["Sarah Chen", "James Okafor"]);
  });

  it("strips a byte order mark from pasted JSON", () => {
    const json = '{"meeting":{"title":"X"},"transcript":[]}';
    expect(normaliseTranscript("\uFEFF" + json, {})).toBe(json);
  });

  it("carries the optional date through", () => {
    const raw = normaliseTranscript(PLAIN, { title: "Sync", heldAt: "2026-07-20" });
    expect(parseTranscript(raw).heldAt).toEqual(new Date("2026-07-20"));
  });

  it("requires a title for non-JSON input", () => {
    expect(() => normaliseTranscript(PLAIN, {})).toThrow(/title/i);
  });

  it("ignores scattered junk lines but keeps the transcript", () => {
    const messy = "Recording started\n" + PLAIN + "\nRecording stopped";
    const parsed = parseTranscript(normaliseTranscript(messy, { title: "Sync" }));
    expect(parsed.utterances).toHaveLength(3);
    // Junk must be dropped, not glued onto the last speaker's words.
    expect(parsed.utterances[2].text).toBe("Good, then we are done here.");
  });

  it("keeps wrapped continuation lines with their speaker", () => {
    const wrapped = [
      "Sarah Chen: We agreed to move the launch to Friday because the",
      "vendor slipped a week on the integration work.",
      "James Okafor: Understood. I will update the plan tonight",
      "and send it round tomorrow morning.",
    ].join("\n");
    const parsed = parseTranscript(normaliseTranscript(wrapped, { title: "Sync" }));
    expect(parsed.utterances).toHaveLength(2);
    expect(parsed.utterances[0].text).toBe(
      "We agreed to move the launch to Friday because the vendor slipped a week on the integration work.",
    );
    expect(parsed.utterances[1].text).toBe(
      "Understood. I will update the plan tonight and send it round tomorrow morning.",
    );
  });

  it("drops a banner even when the speech above was cut off mid-sentence", () => {
    const cutOff = [
      "Sarah Chen: Morning everyone, quick sync.",
      "James Okafor: So basically we should just--",
      "Recording stopped",
    ].join("\n");
    const parsed = parseTranscript(normaliseTranscript(cutOff, { title: "Sync" }));
    expect(parsed.utterances).toHaveLength(2);
    expect(parsed.utterances[1].text).toBe("So basically we should just--");
  });

  it("tells VTTs with no speaker tags apart from ones with only one", () => {
    const noTags = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello team.\n";
    expect(() => normaliseTranscript(noTags, { title: "X" })).toThrow(/no speaker tags/);
    const oneTag = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Sarah Chen>Hello team.</v>\n";
    expect(() => normaliseTranscript(oneTag, { title: "X" })).toThrow(/only one speaker line/);
  });

  it("rejects text with no recognisable speaker lines", () => {
    expect(() => normaliseTranscript("just some notes\nwith no speakers at all", { title: "X" })).toThrow(
      NormaliseError,
    );
    expect(() => normaliseTranscript("", { title: "X" })).toThrow(NormaliseError);
  });
});
