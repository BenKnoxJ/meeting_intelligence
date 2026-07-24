import type { ParsedTranscript } from "./parse";

// Paragraph-sized chunks: small enough that an embedding stays specific to
// one topic, big enough to carry its own context. Matches the ballpark of
// common splitter defaults (LangChain sits at 1000 characters).
export const TARGET_CHUNK_CHARS = 1000;

export interface Chunk {
  chunkIndex: number;
  speakers: string[];
  startSeconds: number;
  endSeconds: number;
  content: string;
}

// A turn is consecutive utterances from one speaker, rendered as
// "Speaker: text" so keyword search and the LLM both see who said what.
interface Turn {
  speaker: string;
  startTime: number;
  endTime: number;
  rendered: string;
}

function toTurns(parsed: ParsedTranscript): Turn[] {
  const turns: Turn[] = [];
  for (const u of parsed.utterances) {
    const last = turns.at(-1);
    if (last && last.speaker === u.speaker) {
      last.rendered += ` ${u.text}`;
      last.endTime = Math.max(last.endTime, u.endTime);
    } else {
      turns.push({
        speaker: u.speaker,
        startTime: u.startTime,
        endTime: u.endTime,
        rendered: `${u.speaker}: ${u.text}`,
      });
    }
  }
  return turns;
}

// A turn longer than the target on its own is cut at sentence boundaries,
// each piece keeping the speaker prefix and the turn's time range.
function splitOversizedTurn(turn: Turn): Turn[] {
  const prefix = `${turn.speaker}: `;
  // The floor stops a pathological speaker name collapsing the budget to
  // zero, which would loop forever below. Such chunks exceed the target.
  const budget = Math.max(TARGET_CHUNK_CHARS - prefix.length, TARGET_CHUNK_CHARS / 2);
  const fragments = turn.rendered
    .slice(prefix.length)
    .split(/(?<=[.!?])\s+/)
    .flatMap((s) => {
      if (s.length <= budget) return [s];
      const slices: string[] = [];
      for (let i = 0; i < s.length; ) {
        let end = Math.min(i + budget, s.length);
        // Step back rather than cut an emoji (or any surrogate pair) in half.
        if (end < s.length && /[\uD800-\uDBFF]/.test(s[end - 1])) end--;
        slices.push(s.slice(i, end));
        i = end;
      }
      return slices;
    });

  const pieces: string[] = [];
  for (const fragment of fragments) {
    const last = pieces.at(-1);
    if (last !== undefined && last.length + 1 + fragment.length <= budget) {
      pieces[pieces.length - 1] = `${last} ${fragment}`;
    } else {
      pieces.push(fragment);
    }
  }
  return pieces.map((text) => ({ ...turn, rendered: prefix + text }));
}

export function chunkTranscript(parsed: ParsedTranscript): Chunk[] {
  const turns = toTurns(parsed).flatMap((t) =>
    t.rendered.length > TARGET_CHUNK_CHARS ? splitOversizedTurn(t) : [t],
  );

  // Pack whole turns up to the target. Each chunk restarts with the previous
  // chunk's last turn so a question and its answer are never stranded on
  // opposite sides of a boundary; the overlap is dropped when it would not
  // leave room for any new turn.
  const grouped: Turn[][] = [];
  let current: Turn[] = [];
  let currentLen = 0;
  for (const turn of turns) {
    const projected = current.length ? currentLen + 1 + turn.rendered.length : turn.rendered.length;
    if (current.length && projected > TARGET_CHUNK_CHARS) {
      grouped.push(current);
      const overlap = current.at(-1)!;
      if (overlap.rendered.length + 1 + turn.rendered.length <= TARGET_CHUNK_CHARS) {
        current = [overlap];
        currentLen = overlap.rendered.length;
      } else {
        current = [];
        currentLen = 0;
      }
    }
    currentLen = current.length ? currentLen + 1 + turn.rendered.length : turn.rendered.length;
    current.push(turn);
  }
  if (current.length) grouped.push(current);

  return grouped.map((chunkTurns, chunkIndex) => ({
    chunkIndex,
    speakers: [...new Set(chunkTurns.map((t) => t.speaker))],
    startSeconds: Math.floor(chunkTurns[0].startTime),
    endSeconds: Math.ceil(Math.max(...chunkTurns.map((t) => t.endTime))),
    content: chunkTurns.map((t) => t.rendered).join("\n"),
  }));
}
