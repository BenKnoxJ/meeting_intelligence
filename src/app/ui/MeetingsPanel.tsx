"use client";

import { useRef, useState } from "react";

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
}: {
  meetings: MeetingRow[];
  scope: number | null;
  loadFailed: boolean;
  onScope: (id: number | null) => void;
  onUploaded: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/meetings", { method: "POST", body: form });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) {
        setError(body?.error ?? "Upload failed. Try again.");
        return;
      }
      onUploaded();
    } catch {
      setError("Upload failed. Check the connection and try again.");
    } finally {
      setUploading(false);
    }
  }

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

      {loadFailed ? (
        <p role="alert" className="text-sm text-foreground-muted">
          The meetings list could not be loaded. Refresh the page to try again.
        </p>
      ) : meetings.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No meetings yet. Upload a transcript below to get started.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {meetings.map((m) => {
            const scoped = scope === m.id;
            return (
              <li key={m.id}>
                <button
                  onClick={() => onScope(scoped ? null : m.id)}
                  aria-pressed={scoped}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    scoped
                      ? "border-accent bg-accent-soft"
                      : "bg-surface hover:border-foreground-muted/40"
                  }`}
                >
                  <span className="block text-sm font-medium">{m.title}</span>
                  <span className="mt-1 block font-mono text-xs text-foreground-muted">
                    {m.held_at ? `${new Date(m.held_at).toLocaleDateString()} · ` : ""}
                    {m.participants.length} people
                  </span>
                  {scoped && (
                    <span className="mt-1 block text-xs text-accent">
                      Questions are scoped to this meeting
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload(file);
            e.target.value = "";
          }}
        />
        <button
          onClick={() => fileInput.current?.click()}
          disabled={uploading}
          className="rounded-lg border border-dashed p-4 text-sm text-foreground-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-60"
        >
          {uploading ? "Storing transcript…" : "Upload a transcript (.json)"}
        </button>
        {pasting ? (
          <div className="flex flex-col gap-2">
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={5}
              aria-label="Paste a transcript"
              placeholder="Paste the transcript JSON here"
              className="rounded-lg border bg-background p-3 font-mono text-xs"
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  const text = pasted.trim();
                  if (!text) return;
                  upload(new File([text], "pasted-transcript.json", { type: "application/json" }));
                  setPasted("");
                  setPasting(false);
                }}
                disabled={uploading || !pasted.trim()}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-contrast disabled:opacity-50"
              >
                Add transcript
              </button>
              <button
                onClick={() => setPasting(false)}
                className="rounded-lg border px-4 py-2 text-sm text-foreground-muted"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setPasting(true)}
            className="text-left text-xs text-foreground-muted hover:text-accent"
          >
            …or paste a transcript instead
          </button>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </aside>
  );
}
