// Turns what people actually have — a Teams VTT export, or plain
// "Name: text" lines — into the transcript contract, so everything
// downstream (parse, chunk, embed, retrieve) stays untouched. Our own JSON
// passes straight through.

export class NormaliseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NormaliseError";
  }
}

interface RawUtterance {
  speaker: string;
  start_time: number;
  end_time: number;
  text: string;
}

// Plain transcripts without timestamps get estimates from speaking pace.
const WORDS_PER_SECOND = 2.3;

const toSeconds = (stamp: string): number => {
  const parts = stamp.split(":").map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
};

function fromVtt(text: string): RawUtterance[] {
  const utterances: RawUtterance[] = [];
  const cues = text.split(/\r?\n\r?\n/);
  for (const cue of cues) {
    const lines = cue.split(/\r?\n/).filter((l) => l.trim());
    const timeIndex = lines.findIndex((l) => l.includes("-->"));
    if (timeIndex === -1) continue;
    const [startRaw, endRaw] = lines[timeIndex].split("-->").map((s) => s.trim().split(" ")[0]);
    const payload = lines
      .slice(timeIndex + 1)
      .join(" ")
      .trim();
    if (!payload) continue;
    const voice = payload.match(/^<v\s+([^>]+)>([\s\S]*?)(?:<\/v>)?$/);
    if (!voice) continue;
    utterances.push({
      speaker: voice[1].trim(),
      start_time: toSeconds(startRaw.replace(",", ".").split(".")[0]) + Number(`0.${(startRaw.split(/[.,]/)[1] ?? "0")}`),
      end_time: toSeconds(endRaw.replace(",", ".").split(".")[0]) + Number(`0.${(endRaw.split(/[.,]/)[1] ?? "0")}`),
      text: voice[2].trim(),
    });
  }
  return utterances;
}

const PLAIN_LINE = /^(?:\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s+)?(.{1,80}?):\s+(.+)$/;

function fromPlain(text: string): RawUtterance[] {
  const utterances: RawUtterance[] = [];
  let cursor = 0;
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(PLAIN_LINE);
    if (!match) {
      // A wrapped line belongs to whoever was speaking; losing it silently
      // would lose real content from the corpus. But it has to read like a
      // wrap from both sides: the previous fragment stopped mid-sentence AND
      // this line carries on in lowercase. Anything less gets dropped —
      // banners like "Recording stopped" trail interrupted speech too, and a
      // dropped line is recoverable where a corrupted utterance is not.
      const last = utterances[utterances.length - 1];
      const trailing = line.trim();
      const midSentence = last && !/[.!?]["')\]]?$/.test(last.text);
      if (last && trailing && midSentence && /^[a-z]/.test(trailing)) {
        last.text += ` ${trailing}`;
        last.end_time = Math.round((last.end_time + trailing.split(/\s+/).length / WORDS_PER_SECOND) * 10) / 10;
        cursor = last.end_time + 1;
      }
      continue;
    }
    const [, stamp, speaker, spoken] = match;
    // A "speaker" that is itself a timestamp or a URL is an agenda line or a
    // link, not a person.
    if (/^\[?\d{1,2}:\d{2}(:\d{2})?\]?$/.test(speaker.trim()) || speaker.includes("://")) continue;
    const seconds = spoken.split(/\s+/).length / WORDS_PER_SECOND;
    const start = stamp ? toSeconds(stamp) : cursor;
    const end = start + Math.max(seconds, 1);
    utterances.push({
      speaker: speaker.trim(),
      start_time: Math.round(start * 10) / 10,
      end_time: Math.round(end * 10) / 10,
      text: spoken.trim(),
    });
    // A one-second pause between speakers keeps estimates realistic.
    cursor = end + 1;
  }
  return utterances;
}

export function normaliseTranscript(
  text: string,
  opts: { title?: string; heldAt?: string },
): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) return trimmed;

  if (!opts.title?.trim()) {
    throw new NormaliseError("give the meeting a title so it can be saved");
  }

  const isVtt = /^WEBVTT/i.test(trimmed);
  const utterances = isVtt ? fromVtt(trimmed) : fromPlain(trimmed);
  if (utterances.length < 2) {
    throw new NormaliseError(
      isVtt
        ? utterances.length === 1
          ? "only one speaker line was recognised in this VTT — a transcript needs at least two"
          : "this VTT has no speaker tags — export it from Teams with speaker attribution on, or paste the transcript as lines like \"Sarah Chen: what she said\""
        : "fewer than two speaker lines were recognised — supported: this app's JSON, a Teams VTT export, or lines like \"Sarah Chen: what she said\"",
    );
  }

  return JSON.stringify({
    meeting: {
      title: opts.title.trim(),
      ...(opts.heldAt ? { held_at: new Date(opts.heldAt).toISOString() } : {}),
    },
    transcript: utterances,
  });
}
