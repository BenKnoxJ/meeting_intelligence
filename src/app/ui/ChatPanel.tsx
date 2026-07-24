"use client";

import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { MAX_QUESTION_CHARS } from "../../lib/limits";

interface Citation {
  source: number;
  meetingTitle: string;
  speakers: string[];
  startSeconds: number;
  endSeconds: number;
}

interface Retrieved {
  content: string;
}

export interface Exchange {
  question: string;
  answer?: string;
  citations?: Citation[];
  retrieved?: Retrieved[];
  truncated?: boolean;
  error?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};

const SUGGESTIONS = [
  "What was decided in the steering committee?",
  "How did the go-live date change over time?",
  "What did Maya commit to across all the meetings?",
];

function CitationChips({ citations, retrieved }: { citations: Citation[]; retrieved: Retrieved[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!citations.length) return null;
  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {citations.map((c) => (
          <button
            key={c.source}
            onClick={() => setOpen(open === c.source ? null : c.source)}
            aria-expanded={open === c.source}
            className={`rounded-md border px-2.5 py-2 font-mono text-xs transition-colors md:py-1 ${
              open === c.source
                ? "border-accent bg-accent text-accent-contrast"
                : "border-accent/40 bg-accent-soft text-accent hover:border-accent"
            }`}
          >
            [{c.source}] {c.meetingTitle} · {clock(c.startSeconds)} · {c.speakers.join(", ")}
          </button>
        ))}
      </div>
      {open !== null && retrieved[open - 1] && (
        <blockquote className="flex flex-col gap-2 border-l-2 border-accent bg-background-tint p-3 font-mono text-xs leading-relaxed text-foreground-muted">
          {retrieved[open - 1].content.split("\n").map((line, i) => {
            const turn = line.match(/^(.{1,80}?): (.*)$/);
            return turn ? (
              <p key={i}>
                <span className="font-semibold text-foreground">{turn[1]}</span> {turn[2]}
              </p>
            ) : (
              <p key={i}>{line}</p>
            );
          })}
        </blockquote>
      )}
    </div>
  );
}

export function ChatPanel({
  exchanges,
  busy,
  hasMeetings,
  onAsk,
}: {
  exchanges: Exchange[];
  busy: boolean;
  hasMeetings: boolean;
  onAsk: (question: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  // New questions and answers land at the bottom; keep them in view.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [exchanges]);

  function submit() {
    const q = draft.trim();
    if (!q || busy) return;
    setDraft("");
    onAsk(q);
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="flex-1 space-y-6 overflow-y-auto p-5 md:p-8">
        {exchanges.length === 0 && (
          <div className="mx-auto max-w-md pt-12 text-center">
            <h2 className="text-lg font-semibold">Ask your meetings anything</h2>
            <p className="mt-2 text-sm text-foreground-muted">
              {hasMeetings
                ? "Answers come only from your transcripts, and every claim shows its source."
                : "Upload a transcript first, then ask about its discussions, decisions and action items."}
            </p>
            {hasMeetings && (
              <div className="mt-6 flex flex-col gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => onAsk(s)}
                    disabled={busy}
                    className="flex items-center gap-2.5 rounded-lg border bg-surface p-3 text-left text-sm text-foreground-muted transition-colors hover:border-accent hover:text-foreground"
                  >
                    <span aria-hidden className="text-accent">
                      ›
                    </span>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {exchanges.map((x, i) => (
          <div key={i} className="mx-auto flex max-w-2xl flex-col gap-3">
            <p className="self-end rounded-xl rounded-br-sm bg-accent-soft px-4 py-2.5 text-sm">
              {x.question}
            </p>
            {x.error ? (
              <p role="alert" className="self-start rounded-lg bg-danger-soft p-3 text-sm text-danger">
                {x.error}
              </p>
            ) : x.answer === undefined ? (
              <p aria-label="Reading your meetings" className="self-start px-1 text-xl text-foreground-muted">
                <span className="thinking-dot">·</span>
                <span className="thinking-dot">·</span>
                <span className="thinking-dot">·</span>
              </p>
            ) : (
              <div className="self-start rounded-xl rounded-bl-sm border bg-surface p-4 shadow-[var(--surface-shadow)]">
                <div className="answer-body text-sm leading-relaxed">
                  <Markdown>{x.answer}</Markdown>
                </div>
                {x.truncated && (
                  <p className="mt-2 text-xs text-foreground-muted">
                    This answer hit the length cap and may be incomplete.
                  </p>
                )}
                <CitationChips citations={x.citations ?? []} retrieved={x.retrieved ?? []} />
              </div>
            )}
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="border-t bg-surface/60 p-4"
      >
        <div className="mx-auto flex max-w-2xl gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask about decisions, discussions, action items…"
            maxLength={MAX_QUESTION_CHARS}
            aria-label="Your question"
            className="flex-1 rounded-lg border bg-background px-4 py-2.5 text-sm placeholder:text-foreground-muted/70"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            className="rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-contrast transition-opacity disabled:opacity-50"
          >
            Ask
          </button>
        </div>
      </form>
    </section>
  );
}
