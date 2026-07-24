"use client";

import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { MAX_QUESTION_CHARS } from "../../lib/limits";
import type { MeetingRow } from "./MeetingsPanel";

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

// Inline [1] and [1, 3] markers become markdown links the renderer turns
// into citation badges; the numbers stay visible either way.
function withCiteLinks(answer: string): string {
  // Code spans keep their brackets untouched.
  return answer
    .split(/(`[^`]*`)/)
    .map((part) =>
      part.startsWith("`")
        ? part
        : part.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_, group: string) =>
            group
              .split(",")
              .map((n) => `[${n.trim()}](#src-${n.trim()})`)
              .join(" "),
          ),
    )
    .join("");
}

function AnswerCard({ x }: { x: Exchange }) {
  const [open, setOpen] = useState<number | null>(null);
  const [showSources, setShowSources] = useState(false);
  const citations = x.citations ?? [];
  const retrieved = x.retrieved ?? [];
  const toggle = (n: number) => setOpen(open === n ? null : n);

  return (
    <div className="self-start rounded-xl rounded-bl-sm border bg-surface p-4 shadow-[var(--surface-shadow)]">
      <div className="answer-body text-sm leading-relaxed">
        <Markdown
          components={{
            a: ({ href, children }) => {
              const cite = href?.startsWith("#src-") ? Number(href.slice(5)) : null;
              // A real link stays a link; only citation markers become badges.
              if (cite === null)
                return (
                  <a href={href} className="text-accent underline" target="_blank" rel="noreferrer">
                    {children}
                  </a>
                );
              if (!retrieved[cite - 1]) return <span>[{children}]</span>;
              return (
                <button
                  onClick={() => toggle(cite)}
                  aria-expanded={open === cite}
                  className={`mx-0.5 inline-block rounded border px-1 font-mono text-[0.7rem] align-baseline transition-colors ${
                    open === cite
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-accent/40 bg-accent-soft text-accent hover:border-accent"
                  }`}
                >
                  {children}
                </button>
              );
            },
          }}
        >
          {withCiteLinks(x.answer ?? "")}
        </Markdown>
      </div>
      {x.truncated && (
        <p className="mt-2 text-xs text-foreground-muted">
          This answer hit the length cap and may be incomplete.
        </p>
      )}
      {citations.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          <button
            onClick={() => setShowSources(!showSources)}
            aria-expanded={showSources || open !== null}
            className="self-start text-xs text-foreground-muted transition-colors hover:text-accent"
          >
            Sources · {citations.length} {showSources ? "▾" : "▸"}
          </button>
          {(showSources || open !== null) && (
          <div className="flex flex-wrap gap-1.5">
            {citations.map((c) => (
              <button
                key={c.source}
                onClick={() => toggle(c.source)}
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
          )}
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
      )}
    </div>
  );
}

function BriefSection<T>({
  label,
  items,
  render,
}: {
  label: string;
  items: T[];
  render: (item: T, i: number) => React.ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  if (items.length === 0) return null;
  const visible = showAll ? items : items.slice(0, 5);
  return (
    <div className="border-t pt-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">
        {label} <span className="font-normal">· {items.length}</span>
      </p>
      <ul className="mt-2 flex flex-col gap-1.5 text-sm leading-relaxed">
        {visible.map((item, i) => (
          <li key={i} className="flex gap-2.5">
            <span className="select-none font-mono text-xs leading-6 text-accent">{i + 1}</span>
            <span className="min-w-0">{render(item, i)}</span>
          </li>
        ))}
      </ul>
      {items.length > 5 && (
        <button
          onClick={() => setShowAll(!showAll)}
          className="mt-2 text-xs text-accent hover:underline"
        >
          {showAll ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
}

function MeetingBrief({ meeting }: { meeting: MeetingRow }) {
  if (!meeting.summary) return null;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 rounded-xl border bg-surface p-4 shadow-[var(--surface-shadow)]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">
          Meeting brief
        </p>
        {meeting.held_at && (
          <p className="font-mono text-xs text-foreground-muted">
            {new Date(meeting.held_at).toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
              timeZone: "UTC",
            })}
          </p>
        )}
      </div>
      <p className="text-sm leading-relaxed">{meeting.summary}</p>
      <BriefSection label="Decisions" items={meeting.decisions} render={(d) => d} />
      <BriefSection
        label="Action items"
        items={meeting.action_items}
        render={(a) => (
          <>
            <span className="font-medium">{a.owner}</span> — {a.item}
            {a.due && <span className="text-foreground-muted"> · {a.due}</span>}
          </>
        )}
      />
    </div>
  );
}

export function ChatPanel({
  exchanges,
  busy,
  hasMeetings,
  scoped,
  onAsk,
  onNewChat,
}: {
  exchanges: Exchange[];
  busy: boolean;
  hasMeetings: boolean;
  scoped: MeetingRow | null;
  onAsk: (question: string) => void;
  onNewChat: () => void;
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
        {exchanges.length > 0 && (
          <div className="mx-auto flex max-w-2xl justify-end">
            <button
              onClick={onNewChat}
              disabled={busy}
              className="rounded-lg border bg-surface px-3 py-1.5 text-xs font-medium text-foreground-muted shadow-sm transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
            >
              New chat
            </button>
          </div>
        )}
        {scoped && <MeetingBrief key={scoped.id} meeting={scoped} />}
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
              <AnswerCard x={x} />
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
