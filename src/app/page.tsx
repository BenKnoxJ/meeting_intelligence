"use client";

import { useCallback, useEffect, useState } from "react";
import { BRAND } from "../lib/brand";
import { ChatPanel, type Exchange } from "./ui/ChatPanel";
import { MeetingsPanel, type MeetingRow } from "./ui/MeetingsPanel";

export default function Home() {
  const [meetings, setMeetings] = useState<MeetingRow[]>([]);
  const [scope, setScope] = useState<number | null>(null);
  const [exchanges, setExchanges] = useState<Exchange[]>(() => {
    // Restored synchronously so the save effect can never race it (React
    // StrictMode runs effects twice in dev). Only finished exchanges count.
    if (typeof window === "undefined") return [];
    try {
      const saved = JSON.parse(localStorage.getItem("meeting-intelligence-chat") ?? "[]");
      return Array.isArray(saved)
        ? saved.filter((x) => x && typeof x.question === "string" && (x.answer !== undefined || x.error))
        : [];
    } catch {
      return [];
    }
  });
  const [busy, setBusy] = useState(false);

  // The conversation lives in this browser only. Nothing on the server.
  useEffect(() => {
    try {
      localStorage.setItem(
        "meeting-intelligence-chat",
        JSON.stringify(exchanges.filter((x) => x.answer !== undefined || x.error).slice(-50)),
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

  async function ask(question: string) {
    setBusy(true);
    setExchanges((prev) => [...prev, { question }]);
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
      const body = await res.json().catch(() => null);
      setExchanges((prev) =>
        prev.map((x, i) =>
          i === prev.length - 1
          ? res.ok && body
            ? { question, ...body }
            : { question, error: body?.error ?? "The answer service had a problem. Try again." }
          : x,
        ),
      );
    } catch {
      setExchanges((prev) =>
        prev.map((x, i) =>
          i === prev.length - 1
            ? { question, error: "The question could not be sent. Check the connection and try again." }
            : x,
        ),
      );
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
      </header>
      <main className="flex min-h-0 flex-1 flex-col md:flex-row">
        <MeetingsPanel
          meetings={meetings}
          scope={scope}
          loadFailed={listFailed}
          onScope={setScope}
          onUploaded={loadMeetings}
        />
        <ChatPanel
          exchanges={exchanges}
          busy={busy}
          hasMeetings={meetings.length > 0}
          scoped={scopedMeeting ?? null}
          onAsk={ask}
          onNewChat={() => setExchanges([])}
        />
      </main>
    </div>
  );
}
