"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BRAND } from "../lib/brand";
import { ChatPanel, type Exchange } from "./ui/ChatPanel";
import { MeetingsPanel, type MeetingRow } from "./ui/MeetingsPanel";

export default function Home() {
  const [meetings, setMeetings] = useState<MeetingRow[]>([]);
  const [scope, setScope] = useState<number | null>(null);
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  // Restore happens in an effect so server and first client render agree
  // (no hydration mismatch); the ref stops the save effect wiping the
  // saved chat before the restore has run (StrictMode-safe).
  const restored = useRef(false);
  const skipSave = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // The save effect runs in this same commit with the stale initial state;
    // the skip flag stops it writing [] over the saved chat (StrictMode runs
    // this pair twice, so the flag is set on every restore run).
    skipSave.current = true;
    try {
      const saved = JSON.parse(localStorage.getItem("meeting-intelligence-chat") ?? "[]");
      if (Array.isArray(saved)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring persisted state on mount; runs once, after paint
        setExchanges(
          saved.filter(
            (x) =>
              x &&
              typeof x.question === "string" &&
              (x.answer !== undefined || x.error) &&
              (x.citations === undefined || Array.isArray(x.citations)) &&
              (x.retrieved === undefined || Array.isArray(x.retrieved)),
          ),
        );
      }
    } catch {
      // an unreadable saved chat starts fresh
    }
    restored.current = true;
  }, []);

  // The conversation lives in this browser only. Nothing on the server.
  useEffect(() => {
    if (!restored.current) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    // An answer still arriving would rewrite the same saved chat on every
    // word, so the write waits until it has finished.
    if (exchanges.some((x) => x.streaming)) return;
    try {
      localStorage.setItem(
        "meeting-intelligence-chat",
        JSON.stringify(
          exchanges.filter((x) => !x.streaming && (x.answer !== undefined || x.error)).slice(-50),
        ),
      );
    } catch {
      // storage full or blocked: the chat still works, it just won't persist
    }
  }, [exchanges]);

  const [listFailed, setListFailed] = useState(false);

  const loadMeetings = useCallback(async () => {
    try {
      const res = await fetch("/api/meetings");
      if (!res.ok) throw new Error();
      setMeetings((await res.json()).meetings);
      setListFailed(false);
    } catch {
      setListFailed(true);
    }
  }, []);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after the awaits inside
    // loadMeetings, never synchronously in the effect body, so the
    // cascading-render concern this rule guards against does not apply.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMeetings();
  }, [loadMeetings]);

  const onMeetingDeleted = useCallback((id: number) => {
    setScope((prev) => (prev === id ? null : prev));
    setMeetings((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const replaceLast = useCallback((exchange: Exchange) => {
    setExchanges((prev) => prev.map((x, i) => (i === prev.length - 1 ? exchange : x)));
  }, []);

  async function ask(question: string) {
    setBusy(true);
    // No answer field yet: the thinking indicator holds until the first word
    // arrives, rather than flashing an empty answer box.
    setExchanges((prev) => [...prev, { question, streaming: true }]);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question,
          meetingId: scope ?? undefined,
          history: exchanges
            .filter((x) => x.answer && !x.error)
            .slice(-3)
            .map((x) => ({ question: x.question, answer: x.answer })),
        }),
      });
      // The request is checked before any streaming starts, so a rejected
      // question still arrives as an ordinary status code and JSON body.
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        replaceLast({
          question,
          error: body?.error ?? "The answer service had a problem. Try again.",
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let answer = "";
      let finished = false;

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // A chunk can split a line anywhere, so the tail is held back until
        // the newline that completes it arrives.
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const raw of lines) {
          if (!raw.trim()) continue;
          let event: { t?: string; v?: string; message?: string } & Partial<Exchange>;
          try {
            event = JSON.parse(raw);
          } catch {
            continue;
          }
          if (event.t === "text") {
            answer += event.v ?? "";
            replaceLast({ question, answer, streaming: true });
          } else if (event.t === "done") {
            finished = true;
            replaceLast({
              question,
              answer: event.answer ?? answer,
              citations: event.citations,
              retrieved: event.retrieved,
              truncated: event.truncated,
            });
          } else if (event.t === "error") {
            finished = true;
            replaceLast({
              question,
              error: event.message ?? "The answer service had a problem. Try again.",
            });
          }
        }
      }

      // The stream ended without a closing event: the connection dropped
      // part-way. Say so rather than leaving half an answer on screen.
      if (!finished) {
        replaceLast({ question, error: "The answer stopped part way through. Try again." });
      }
    } catch {
      replaceLast({
        question,
        error: "The question could not be sent. Check the connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  const scopedMeeting = meetings.find((m) => m.id === scope);

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-baseline gap-3 border-b px-5 py-4 md:px-8">
        <h1 className="text-lg font-semibold tracking-tight">{BRAND.name}</h1>
        <p className="hidden font-mono text-xs text-foreground-muted sm:block">{BRAND.tagline}</p>
        {scopedMeeting && (
          <p className="ml-auto font-mono text-xs text-accent">asking: {scopedMeeting.title}</p>
        )}
        <button
          onClick={() => setExchanges([])}
          disabled={busy}
          className={`${scopedMeeting ? "" : "ml-auto "}rounded-lg border bg-surface px-3 py-1.5 text-xs font-medium text-foreground-muted shadow-sm transition-colors hover:border-accent hover:text-accent disabled:opacity-50`}
        >
          New chat
        </button>
      </header>
      <main className="flex min-h-0 flex-1 flex-col md:flex-row">
        <MeetingsPanel
          meetings={meetings}
          scope={scope}
          loadFailed={listFailed}
          onScope={setScope}
          onUploaded={loadMeetings}
          onDeleted={onMeetingDeleted}
        />
        <ChatPanel
          exchanges={exchanges}
          busy={busy}
          hasMeetings={meetings.length > 0}
          scoped={scopedMeeting ?? null}
          onAsk={ask}
        />
      </main>
    </div>
  );
}
