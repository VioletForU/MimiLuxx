"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AssigneePicker, { type PickerMember } from "@/components/drafts/AssigneePicker";

type Draft = {
  id: string;
  title: string;
  description: string;
  priority: "critical" | "high" | "normal" | "low";
  suggested_committee_id: string | null;
  suggested_assignee_id: string | null;
  /** Everyone the task goes to: the primary assignee first, then the others. */
  assignee_ids?: string[];
  needs_assignee: boolean;
  source_quote: string | null;
  due_date: string | null;
  status: string;
};

/** What POST /api/drafts/approve answers. */
type ApproveResult = {
  approved: number;
  approved_draft_ids: string[];
  notified_in_app: number;
  kept_by_you: number;
  /** Extra copies made for the 2nd, 3rd... assignee of a draft. */
  extra_tasks?: number;
  extra_skipped?: number;
  emails: { sent: number; failed: number; skipped: number };
  skipped: { draft_id: string; reason: string }[];
};

const SKIP_TEXT: Record<string, string> = {
  not_allowed: "you can't approve it",
  assignee_not_allowed: "its assignee isn't in a committee you lead",
  already_reviewed: "it was already approved or rejected",
  not_found: "it no longer exists",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Props = {
  organizationId: string;
  committeeNames?: Record<string, string>;
  memberNames?: Record<string, string>;
  /** Everyone who can be picked as an assignee, with the committees they are in. */
  members?: PickerMember[];
};

// Same limit as the server (MAX_APPROVE_AT_ONCE in lib/taskDrafts.ts).
const MAX_AT_ONCE = 20;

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
  members,
}: Props) {
  const [transcript, setTranscript] = useState("");
  const [loading, setLoading] = useState(false);
  // A draft id while one is being reviewed, "all" during a bulk action.
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const router = useRouter();
  // Set the instant a click is handled, before React re-renders the disabled buttons,
  // so a fast double click can never start two approvals.
  const working = useRef(false);

  const pickerMembers = useMemo<PickerMember[]>(
    () =>
      members ??
      Object.entries(memberNames).map(([id, name]) => ({ id, name, committeeIds: [] as string[] })),
    [members, memberNames]
  );
  const pickerCommittees = useMemo(
    () => Object.entries(committeeNames).map(([id, name]) => ({ id, name })),
    [committeeNames]
  );

  // Saves who a draft is assigned to. Throws with a readable message so the picker can show it.
  async function saveAssignees(draft: Draft, ids: string[]) {
    const res = await fetch(`/api/drafts/${draft.id}/assignees`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignee_ids: ids }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 404) await load();
      throw new Error(data.error ?? "Could not update the assignees.");
    }
    const saved: string[] = data.assignee_ids ?? ids;
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === draft.id ? { ...d, assignee_ids: saved, suggested_assignee_id: saved[0] ?? null, needs_assignee: saved.length === 0 } : d
      )
    );
  }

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

  // Rejects a draft. Returns an error message, or null on success.
  async function rejectDraft(d: Draft): Promise<string | null> {
    const res = await fetch(`/api/drafts/${d.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rejected" }),
    });
    if (res.ok) return null;
    const r = await res.json().catch(() => ({}));
    return r.error ?? "Could not update the draft.";
  }

  // "Approve & Send": the server creates the tasks, notifies the assignees (in-app and email)
  // and marks the drafts approved in one step. Repeating it does nothing.
  async function approveAndSend(batch: Draft[]) {
    const res = await fetch("/api/drafts/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draft_ids: batch.map((d) => d.id) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Someone else (or another tab) already handled it: show the real list again.
      if (res.status === 404 || res.status === 409) await load();
      throw new Error(data.error ?? "Could not approve the drafts.");
    }
    return data as ApproveResult;
  }

  function describe(total: ApproveResult) {
    const tasks = total.approved + (total.extra_tasks ?? 0);
    const bits = [`${plural(tasks, "task")} created.`];
    if (total.notified_in_app > 0) bits.push(`${plural(total.notified_in_app, "member")} notified in the app.`);
    if (total.emails.sent > 0) bits.push(`${plural(total.emails.sent, "email")} sent.`);
    if (total.kept_by_you > 0) bits.push(`${plural(total.kept_by_you, "task")} had no assignee and stayed with you.`);
    setMessage(bits.join(" "));

    const warn: string[] = [];
    if (total.emails.failed > 0) {
      warn.push(
        `${plural(total.emails.failed, "email")} couldn't be sent. The in-app notification still arrived and the problem was logged.`
      );
    }
    if ((total.extra_skipped ?? 0) > 0) {
      warn.push(
        `${plural(total.extra_skipped ?? 0, "assignee")} skipped because they aren't in a committee you lead.`
      );
    }
    if (total.skipped.length > 0) {
      const why = Array.from(new Set(total.skipped.map((x) => SKIP_TEXT[x.reason] ?? x.reason))).join("; ");
      warn.push(`${plural(total.skipped.length, "draft")} skipped: ${why}.`);
    }
    setWarning(warn.length > 0 ? warn.join(" ") : null);
  }

  async function review(draft: Draft, action: "approved" | "rejected") {
    if (working.current) return;
    working.current = true;
    setBusyId(draft.id);
    setError(null);
    setMessage(null);
    setWarning(null);
    try {
      if (action === "approved") {
        const result = await approveAndSend([draft]);
        describe(result);
        setDrafts((prev) => prev.filter((d) => !result.approved_draft_ids.includes(d.id)));
        router.refresh();
      } else {
        const failed = await rejectDraft(draft);
        if (failed) {
          setError(failed);
          return;
        }
        setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the server.");
    } finally {
      working.current = false;
      setBusyId(null);
    }
  }

  async function reviewAll(action: "approved" | "rejected") {
    if (working.current) return;
    const confirmText =
      action === "approved"
        ? `Approve & send all ${drafts.length} drafts? The tasks are created and assigned members are notified by email and in the app.`
        : `Reject all ${drafts.length} drafts?`;
    if (!window.confirm(confirmText)) return;

    working.current = true;
    setBusyId("all");
    setError(null);
    setMessage(null);
    setWarning(null);
    try {
      if (action === "approved") {
        // The server takes up to MAX_AT_ONCE drafts per request.
        const total: ApproveResult = {
          approved: 0,
          approved_draft_ids: [],
          notified_in_app: 0,
          kept_by_you: 0,
          emails: { sent: 0, failed: 0, skipped: 0 },
          skipped: [],
        };
        try {
          for (let i = 0; i < drafts.length; i += MAX_AT_ONCE) {
            const r = await approveAndSend(drafts.slice(i, i + MAX_AT_ONCE));
            total.approved += r.approved;
            total.approved_draft_ids.push(...r.approved_draft_ids);
            total.notified_in_app += r.notified_in_app;
            total.kept_by_you += r.kept_by_you;
            total.extra_tasks = (total.extra_tasks ?? 0) + (r.extra_tasks ?? 0);
            total.extra_skipped = (total.extra_skipped ?? 0) + (r.extra_skipped ?? 0);
            total.emails.sent += r.emails.sent;
            total.emails.failed += r.emails.failed;
            total.emails.skipped += r.emails.skipped;
            total.skipped.push(...r.skipped);
          }
        } finally {
          // Whatever was approved before an error is real: show it and drop it from the list.
          if (total.approved > 0) {
            describe(total);
            setDrafts((prev) => prev.filter((d) => !total.approved_draft_ids.includes(d.id)));
            router.refresh();
          }
        }
      } else {
        for (const d of [...drafts]) {
          const failed = await rejectDraft(d);
          if (failed) {
            setError(`"${d.title}": ${failed}`);
            return;
          }
          setDrafts((prev) => prev.filter((x) => x.id !== d.id));
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the server.");
    } finally {
      working.current = false;
      setBusyId(null);
      await load();
    }
  }

  const assignees = (d: Draft) =>
    d.assignee_ids ?? (d.suggested_assignee_id ? [d.suggested_assignee_id] : []);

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
      {message && (
        <p role="status" style={{ marginTop: 16 }}>
          {message}
        </p>
      )}
      {warning && (
        <p role="alert" style={{ color: "#92400e", marginTop: 8 }}>
          {warning}
        </p>
      )}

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
              {busyId === "all" ? "Sending…" : "Approve & Send all"}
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

                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 12 }}>
                  {d.suggested_committee_id && (
                    <span style={s.pill}>
                      {committeeNames[d.suggested_committee_id] ?? "Committee suggested"}
                    </span>
                  )}
                  {d.due_date && <span style={s.pill}>Due {formatDue(d.due_date)}</span>}
                </div>

                <div style={{ marginTop: 12 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.4, color: "#6b7280" }}>
                    ASSIGNED TO
                  </span>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 6 }}>
                    {assignees(d).map((id) => (
                      <span key={id} style={{ ...s.pill, display: "inline-flex", alignItems: "center", gap: 6, background: "#fff", borderColor: "#111" }}>
                        {memberNames[id] ?? "Member"}
                        <button
                          type="button"
                          aria-label={`Remove ${memberNames[id] ?? "member"} from this task`}
                          disabled={busy}
                          onClick={() => {
                            setError(null);
                            saveAssignees(d, assignees(d).filter((x) => x !== id)).catch((e) =>
                              setError(e instanceof Error ? e.message : "Could not update the assignees.")
                            );
                          }}
                          style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: 14, lineHeight: 1, color: "#6b7280" }}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {assignees(d).length === 0 && (
                      <span style={{ ...s.pill, color: "#6b7280" }}>
                        {d.suggested_committee_id ? "No one yet · committee head, else you" : "No one yet · stays with you"}
                      </span>
                    )}
                    <AssigneePicker
                      members={pickerMembers}
                      committees={pickerCommittees}
                      selected={assignees(d)}
                      disabled={busy}
                      onSave={(ids) => saveAssignees(d, ids)}
                    />
                  </div>
                  {assignees(d).length > 1 && (
                    <p style={{ margin: "6px 0 0", fontSize: 12, color: "#6b7280" }}>
                      Each of the {assignees(d).length} people gets their own copy of this task.
                    </p>
                  )}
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
                    {busyId === d.id ? "Sending…" : "Approve & Send"}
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
