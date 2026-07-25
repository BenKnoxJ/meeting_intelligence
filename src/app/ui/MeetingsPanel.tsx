"use client";

import { useEffect, useRef, useState } from "react";

export interface MeetingRow {
  id: number;
  title: string;
  held_at: string | null;
  participants: Array<{ name: string; email: string | null }>;
  chunk_count: number;
  summary: string | null;
  decisions: string[];
  action_items: Array<{ owner: string; item: string; due: string | null }>;
}

export function MeetingsPanel({
  meetings,
  scope,
  loadFailed,
  onScope,
  onUploaded,
  onDeleted,
}: {
  meetings: MeetingRow[];
  scope: number | null;
  loadFailed: boolean;
  onScope: (id: number | null) => void;
  onUploaded: () => void;
  onDeleted: (id: number) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<"upload" | "paste">("upload");
  const [pasted, setPasted] = useState("");
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteDate, setPasteDate] = useState("");
  const [query, setQuery] = useState("");
  // Keyed by meeting id so one row's confirm/delete phase can never leak into another's.
  const [rowPhase, setRowPhase] = useState<Record<number, "confirming" | "deleting">>({});
  const [deleteError, setDeleteError] = useState<{ id: number; message: string } | null>(null);

  function setRowConfirming(id: number) {
    setRowPhase((prev) => ({ ...prev, [id]: "confirming" }));
  }

  function clearRowPhase(id: number) {
    setRowPhase((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function deleteMeeting(id: number) {
    setRowPhase((prev) => ({ ...prev, [id]: "deleting" }));
    setDeleteError(null);
    try {
      const res = await fetch(`/api/meetings/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setDeleteError({ id, message: body?.error ?? "The meeting could not be deleted. Try again." });
        return;
      }
      clearRowPhase(id);
      onDeleted(id);
    } catch {
      setDeleteError({ id, message: "The meeting could not be deleted. Check the connection and try again." });
    } finally {
      // On failure, drop back to "confirming" (not cleared) so the row still shows yes/no with the error.
      // On success the row is already gone from `meetings`, so this is a harmless no-op.
      setRowPhase((prev) => (prev[id] === "deleting" ? { ...prev, [id]: "confirming" } : prev));
    }
  }

  async function upload(file: File | null, fields: Record<string, string> = {}): Promise<boolean> {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      if (file) form.append("file", file);
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      const res = await fetch("/api/meetings", { method: "POST", body: form });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) {
        setError(body?.error ?? "Upload failed. Try again.");
        return false;
      }
      setAdding(false);
      onUploaded();
      return true;
    } catch {
      setError("Upload failed. Check the connection and try again.");
      return false;
    } finally {
      setUploading(false);
    }
  }

  useEffect(() => {
    if (!adding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAdding(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adding]);

  const needsTitle = pasted.trim().length > 0 && !pasted.trim().startsWith("{") && !pasteTitle.trim();

  const shown = query.trim()
    ? meetings.filter((m) => {
        const q = query.toLowerCase();
        return (
          m.title.toLowerCase().includes(q) ||
          m.participants.some((p) => p.name.toLowerCase().includes(q))
        );
      })
    : meetings;

  return (
    <aside className="flex max-h-[45dvh] w-full shrink-0 flex-col gap-4 overflow-y-auto border-b bg-background-tint p-5 md:max-h-none md:w-80 md:border-b-0 md:border-r">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">
          Meetings
        </h2>
        {scope !== null && (
          <button
            onClick={() => onScope(null)}
            className="text-xs text-accent hover:underline"
          >
            Ask all meetings
          </button>
        )}
      </div>

      <button
        onClick={() => setAdding(true)}
        className="rounded-lg bg-accent p-3 text-sm font-medium text-accent-contrast shadow-sm transition-opacity hover:opacity-90"
      >
        Add a meeting
      </button>

      {meetings.length > 0 && (
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search meetings or people"
          aria-label="Search meetings"
          className="rounded-lg border bg-background px-3 py-2 text-sm placeholder:text-foreground-muted/70"
        />
      )}
      {loadFailed ? (
        <p role="alert" className="text-sm text-foreground-muted">
          The meetings list could not be loaded. Refresh the page to try again.
        </p>
      ) : meetings.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No meetings yet. Upload a transcript below to get started.
        </p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-foreground-muted">No meetings match that search.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((m) => {
            const scoped = scope === m.id;
            const phase = rowPhase[m.id];
            const confirming = phase === "confirming" || phase === "deleting";
            const isDeleting = phase === "deleting";
            return (
              <li key={m.id}>
                <div
                  className={`relative w-full rounded-lg border p-3 text-left transition-colors ${
                    scoped
                      ? "border-accent bg-accent-soft"
                      : "bg-surface hover:border-foreground-muted/40"
                  }`}
                >
                  <button
                    onClick={() => onScope(scoped ? null : m.id)}
                    aria-pressed={scoped}
                    className="block w-full pr-16 text-left"
                  >
                    <span className="block text-sm font-medium">{m.title}</span>
                    <span className="mt-1 block font-mono text-xs text-foreground-muted">
                      {m.held_at ? `${new Date(m.held_at).toLocaleDateString("en-GB", { timeZone: "UTC" })} · ` : ""}
                      {m.participants.length} people
                    </span>
                    {scoped && (
                      <span className="mt-1 block text-xs text-accent">
                        Questions are scoped to this meeting
                      </span>
                    )}
                  </button>
                  <div className="absolute right-2 top-2 flex items-center gap-1 text-xs">
                    {confirming ? (
                      <>
                        <span className="text-foreground-muted">Delete?</span>
                        <button
                          onClick={() => deleteMeeting(m.id)}
                          disabled={isDeleting}
                          aria-label={`Confirm delete ${m.title}`}
                          className="font-medium text-danger hover:underline disabled:opacity-50"
                        >
                          {isDeleting ? "…" : "yes"}
                        </button>
                        <button
                          onClick={() => clearRowPhase(m.id)}
                          disabled={isDeleting}
                          aria-label={`Cancel delete ${m.title}`}
                          className="text-foreground-muted hover:text-accent disabled:opacity-50"
                        >
                          no
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => setRowConfirming(m.id)}
                        aria-label={`Delete ${m.title}`}
                        className="rounded px-1.5 py-0.5 text-foreground-muted hover:bg-danger-soft hover:text-danger"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  {deleteError?.id === m.id && (
                    <p role="alert" className="mt-2 text-xs text-danger">
                      {deleteError.message}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json,.vtt,text/vtt"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload(file, pasteDate ? { held_at: pasteDate } : {});
            e.target.value = "";
          }}
        />
        {adding && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setAdding(false);
            }}
          >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add a meeting"
            className="flex w-full max-w-md flex-col gap-3 rounded-xl border bg-surface p-4 shadow-[var(--surface-shadow)]"
          >
            <div className="flex gap-1 rounded-md bg-background-tint p-1 text-sm">
              {(["upload", "paste"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  aria-pressed={tab === t}
                  className={`flex-1 rounded px-3 py-1.5 capitalize transition-colors ${
                    tab === t ? "bg-surface font-medium shadow-sm" : "text-foreground-muted"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            {tab === "upload" ? (
              <>
                <p className="text-xs text-foreground-muted">
                  A transcript file: this app&apos;s JSON, or a Teams VTT export.
                </p>
                <input
                  type="date"
                  title="Meeting date (optional, VTT files carry no date)"
                  value={pasteDate}
                  onChange={(e) => setPasteDate(e.target.value)}
                  aria-label="Meeting date (optional)"
                  className="rounded-lg border bg-background px-3 py-2 text-sm text-foreground-muted"
                />
                <button
                  onClick={() => fileInput.current?.click()}
                  disabled={uploading}
                  className="rounded-lg border border-dashed p-4 text-sm text-foreground-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-60"
                >
                  {uploading ? "Storing transcript…" : "Choose a file (.json or .vtt)"}
                </button>
              </>
            ) : (
              <>
                <input
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder={pasted.trim().startsWith("{") ? "Meeting title (already in the file)" : "Meeting title (required)"}
                  aria-label="Meeting title"
                  className="rounded-lg border bg-background px-3 py-2 text-sm"
                />
                {needsTitle && (
                  <p className="text-xs text-danger">Give the meeting a title so it can be saved.</p>
                )}
                <input
                  type="date"
                  value={pasteDate}
                  onChange={(e) => setPasteDate(e.target.value)}
                  aria-label="Meeting date (optional)"
                  className="rounded-lg border bg-background px-3 py-2 text-sm text-foreground-muted"
                />
                <textarea
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  rows={5}
                  aria-label="Paste a transcript"
                  placeholder={"Paste the transcript: this app's JSON, a Teams VTT export, or lines like\nSarah Chen: what she said"}
                  className="rounded-lg border bg-background p-3 font-mono text-xs"
                />
                <button
                  onClick={async () => {
                    const text = pasted.trim();
                    if (!text) return;
                    // The pasted transcript survives a failed submit.
                    const ok = await upload(null, {
                      content: text,
                      ...(pasteTitle.trim() ? { title: pasteTitle.trim() } : {}),
                      ...(pasteDate ? { held_at: pasteDate } : {}),
                    });
                    if (ok) {
                      setPasted("");
                      setPasteTitle("");
                      setPasteDate("");
                    }
                  }}
                  disabled={uploading || !pasted.trim() || needsTitle}
                  className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-contrast disabled:opacity-50"
                >
                  {uploading ? "Storing transcript…" : "Add meeting"}
                </button>
              </>
            )}
            {error && (
              <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger">
                {error}
              </p>
            )}
            <button onClick={() => setAdding(false)} className="text-left text-xs text-foreground-muted hover:text-accent">
              Cancel
            </button>
          </div>
          </div>
        )}
      </div>
    </aside>
  );
}
