"use client";

import { useCallback, useEffect, useState } from "react";

type Draft = {
  id: string;
  title: string;
  description: string;
  priority: "critical" | "high" | "normal" | "low";
  suggested_committee_id: string | null;
  suggested_assignee_id: string | null;
  needs_assignee: boolean;
  source_quote: string | null;
  due_date: string | null;
  status: string;
};

type Props = {
  organizationId: string;
  committeeNames?: Record<string, string>;
  memberNames?: Record<string, string>;
};

const PRIORITY_DOT: Record<Draft["priority"], string> = {
  critical: "#ee1c25",
  high: "#ea580c",
  normal: "#6b7280",
  low: "#9ca3af",
};

const s = {
  card: {
    border: "1px solid #e5e5e5",
    borderRadius: 24,
    padding: 24,
    background: "#fff",
    maxWidth: 720,
  } as const,
  label: { fontSize: 12, fontWeight: 700, marginBottom: 8, display: "block" } as const,
  textarea: {
    width: "100%",
    minHeight: 160,
    border: "1px solid #d4d4d4",
    borderRadius: 12,
    padding: 12,
    font: "inherit",
    resize: "vertical",
  } as const,
  primary: {
    background: "#ee1c25",
    color: "#fff",
    border: 0,
    borderRadius: 999,
    padding: "10px 22px",
    fontWeight: 700,
    cursor: "pointer",
  } as const,
  approve: {
    background: "#111",
    color: "#fff",
    border: 0,
    borderRadius: 999,
    padding: "8px 18px",
    fontWeight: 700,
    cursor: "pointer",
  } as const,
  outline: {
    background: "#fff",
    color: "#111",
    border: "1px solid #d4d4d4",
    borderRadius: 999,
    padding: "8px 18px",
    fontWeight: 700,
    cursor: "pointer",
  } as const,
  pill: {
    border: "1px solid #d4d4d4",
    borderRadius: 999,
    padding: "2px 10px",
    fontSize: 12,
    background: "#fafafa",
  } as const,
};

function formatDue(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function DraftGenerator({
  organizationId,
  committeeNames = {},
  memberNames = {},
}: Props) {
  const [transcript, setTranscript] = useState("");
  const [loading, setLoading] = useState(false);
  // A draft id while one is being reviewed, "all" during a bulk action.
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/drafts?organization_id=${organizationId}&status=pending%20review`
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) setDrafts(data.drafts ?? []);
    } catch {
      /* the list just stays as it was */
    }
  }, [organizationId]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/drafts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organization_id: organizationId, transcript }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Something went wrong.");
        return;
      }
      setMessage(data.message ?? null);
      setTranscript("");
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }

  // Creates the real task for a draft. Returns an error message, or null on success.
  async function createTask(d: Draft): Promise<string | null> {
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: d.title,
        description: d.description,
        status: "todo",
        due_date: d.due_date ?? "",
        organization_id: organizationId,
      }),
    });
    if (res.ok) return null;
    const r = await res.json().catch(() => ({}));
    return r.error ?? "Could not create the task.";
  }

  // Marks a draft approved or rejected. Returns an error message, or null on success.
  async function markDraft(d: Draft, action: "approved" | "rejected"): Promise<string | null> {
    const res = await fetch(`/api/drafts/${d.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (res.ok) return null;
    const r = await res.json().catch(() => ({}));
    return r.error ?? "Could not update the draft.";
  }

  async function review(draft: Draft, action: "approved" | "rejected") {
    setBusyId(draft.id);
    setError(null);
    try {
      if (action === "approved") {
        const failed = await createTask(draft);
        if (failed) {
          setError(failed);
          return;
        }
      }
      const failed = await markDraft(draft, action);
      if (failed) {
        setError(failed);
        return;
      }
      setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
      if (action === "approved") window.location.reload();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusyId(null);
    }
  }

  async function reviewAll(action: "approved" | "rejected") {
    const verb = action === "approved" ? "Approve" : "Reject";
    if (!window.confirm(`${verb} all ${drafts.length} drafts?`)) return;

    setBusyId("all");
    setError(null);
    let createdAny = false;
    try {
      for (const d of [...drafts]) {
        if (action === "approved") {
          const failed = await createTask(d);
          if (failed) {
            setError(`"${d.title}": ${failed}`);
            return;
          }
          createdAny = true;
        }
        const failed = await markDraft(d, action);
        if (failed) {
          setError(`"${d.title}": ${failed}`);
          return;
        }
        setDrafts((prev) => prev.filter((x) => x.id !== d.id));
      }
      if (createdAny) window.location.reload();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusyId(null);
      if (action === "approved") await load();
    }
  }

  const tooShort = transcript.trim().length < 20;
  const busy = busyId !== null;

  return (
    <section style={s.card} aria-labelledby="draft-heading">
      <h2 id="draft-heading" style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>
        Generate tasks from a meeting transcript
      </h2>
      <p style={{ color: "#6b7280", margin: "6px 0 20px" }}>
        Paste your meeting notes. We&rsquo;ll suggest tasks for you to review before anything is
        created.
      </p>

      <label htmlFor="transcript" style={s.label}>
        TRANSCRIPT
      </label>
      <textarea
        id="transcript"
        data-tour="ai-transcript"
        style={s.textarea}
        value={transcript}
        maxLength={20000}
        onChange={(e) => setTranscript(e.target.value)}
        placeholder="e.g. Maria will finalize the event budget by Friday. John needs to book the venue."
      />
      <div style={{ display: "flex", justifyContent: "space-between", margin: "12px 0 0" }}>
        <span style={{ fontSize: 12, color: "#6b7280" }}>
          {transcript.length.toLocaleString()} / 20,000
        </span>
        <button
          type="button"
          data-tour="ai-generate"
          onClick={generate}
          disabled={loading || tooShort}
          style={{ ...s.primary, opacity: loading || tooShort ? 0.5 : 1 }}
        >
          {loading ? "Generating…" : "Generate drafts"}
        </button>
      </div>

      {error && (
        <p role="alert" style={{ color: "#b91c1c", marginTop: 16 }}>
          {error}
        </p>
      )}
      {message && <p style={{ marginTop: 16 }}>{message}</p>}

      {drafts.length > 0 && (
        <>
          <h3 style={{ fontSize: 16, fontWeight: 800, margin: "28px 0 0" }}>
            Drafts to review ({drafts.length})
          </h3>
          <div data-tour="ai-review-all" style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button
              type="button"
              style={{ ...s.approve, opacity: busy ? 0.5 : 1 }}
              disabled={busy}
              onClick={() => reviewAll("approved")}
            >
              {busyId === "all" ? "Working…" : "Approve all"}
            </button>
            <button
              type="button"
              style={{ ...s.outline, opacity: busy ? 0.5 : 1 }}
              disabled={busy}
              onClick={() => reviewAll("rejected")}
            >
              Reject all
            </button>
          </div>

          <ul
            style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "grid", gap: 12 }}
          >
            {drafts.map((d, i) => (
              <li key={d.id} data-tour={i === 0 ? "ai-drafts" : undefined} style={{ border: "1px solid #e5e5e5", borderRadius: 16, padding: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span
                    aria-hidden
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      background: PRIORITY_DOT[d.priority],
                    }}
                  />
                  <strong>{d.title}</strong>
                  <span style={{ fontSize: 12, color: "#6b7280" }}>{d.priority}</span>
                </div>

                {d.description && (
                  <p style={{ margin: "8px 0 0", color: "#374151" }}>{d.description}</p>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                  {d.suggested_committee_id && (
                    <span style={s.pill}>
                      {committeeNames[d.suggested_committee_id] ?? "Committee suggested"}
                    </span>
                  )}
                  <span style={s.pill}>
                    {d.suggested_assignee_id
                      ? (memberNames[d.suggested_assignee_id] ?? "Assignee suggested")
                      : "Needs assignee"}
                  </span>
                  {d.due_date && <span style={s.pill}>Due {formatDue(d.due_date)}</span>}
                </div>

                {d.source_quote && (
                  <blockquote
                    style={{
                      margin: "12px 0 0",
                      paddingLeft: 12,
                      borderLeft: "3px solid #e5e5e5",
                      color: "#6b7280",
                      fontSize: 14,
                    }}
                  >
                    {d.source_quote}
                  </blockquote>
                )}

                <div data-tour={i === 0 ? "ai-review" : undefined} style={{ display: "flex", gap: 8, marginTop: 14 }}>
                  <button
                    type="button"
                    style={{ ...s.approve, opacity: busy ? 0.5 : 1 }}
                    disabled={busy}
                    onClick={() => review(d, "approved")}
                  >
                    {busyId === d.id ? "Working…" : "Approve"}
                  </button>
                  <button
                    type="button"
                    style={{ ...s.outline, opacity: busy ? 0.5 : 1 }}
                    disabled={busy}
                    onClick={() => review(d, "rejected")}
                  >
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
