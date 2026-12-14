"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Proposal, ApprovalStage, ProposalEvent } from "@/lib/types/proposal";
import { routeStages } from "@/lib/stageRouting";

type Stage = ApprovalStage;

const EVENT_TEXT: Record<ProposalEvent["action"], string> = {
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  resubmitted: "Resubmitted",
};

function fmt(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const NODE: Record<string, string> = {
  done: "bg-green-600 text-white border-green-600",
  rejected: "bg-red-600 text-white border-red-600",
  active: "bg-brand text-white border-brand ring-4 ring-brand/20",
  upcoming: "bg-white text-ink/50 border-ink/25",
};

export default function ApprovalTracker({
  proposal,
  stages,
  events,
  actorKind,
  isSubmitter,
  userRole,
  submitterName,
  submitterRole,
  orgLabel,
  approverNames,
  statusBadgeClass,
}: {
  proposal: Proposal;
  stages: Stage[];
  events: ProposalEvent[];
  /** From the database: "holder" (your stage), "backup" (you may step in), or null. */
  actorKind: "holder" | "backup" | null;
  isSubmitter: boolean;
  userRole: string;
  submitterName: string;
  submitterRole: string;
  /** e.g. "Student Council · Logistics committee" */
  orgLabel: string | null;
  approverNames: Record<string, string>;
  statusBadgeClass: string;
}) {
  const router = useRouter();
  const routed = routeStages(proposal, stages);
  const active = routed.find((s) => s.isActive) ?? null;
  const isSignatory = !!active && actorKind !== null;
  const decided = proposal.status !== "pending";
  const canResubmit = isSubmitter && proposal.status === "rejected";

  const [editTitle, setEditTitle] = useState(proposal.title);
  const [editDescription, setEditDescription] = useState(proposal.description ?? "");
  const [resubmitting, setResubmitting] = useState(false);

  async function resubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTitle.trim()) {
      setError("Give the proposal a title.");
      return;
    }
    setError(null);
    setResubmitting(true);
    const res = await fetch(`/api/proposals/${proposal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "resubmit", title: editTitle, description: editDescription }),
    });
    setResubmitting(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not resubmit this proposal.");
      return;
    }
    router.refresh();
  }

  const [drawer, setDrawer] = useState(false);
  const [reason, setReason] = useState("");
  const [tip, setTip] = useState<"approve" | "reject" | null>(null);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(action: "approve" | "reject") {
    if (!active) return;
    setError(null);
    setBusy(action);
    const res = await fetch(`/api/proposals/${proposal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stageId: active.id, action, reason: action === "reject" ? reason.trim() : undefined }),
    });
    setBusy(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not update this request.");
      return;
    }
    setDrawer(false);
    setReason("");
    router.refresh();
  }

  const reasonOk = reason.trim().length >= 10;
  const rejectedStage = routed.find((s) => s.status === "rejected");

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      {/* REQUEST CARD */}
      <section className="min-w-0 rounded-2xl border border-ink/15 bg-white p-6 shadow-sm" aria-labelledby="req-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="req-title" className="text-xl font-extrabold">{proposal.title}</h2>
            <p className="mt-1 text-sm text-ink/60">
              Requested by <strong className="text-ink">{submitterName}</strong> · {submitterRole}
            </p>
            {orgLabel && <p className="text-sm text-ink/60">{orgLabel}</p>}
            <p className="text-sm text-ink/60" suppressHydrationWarning>
              Submitted {fmt(proposal.submitted_at ?? proposal.created_at)}
              {(proposal.revision ?? 1) > 1 && ` · revision ${proposal.revision}`}
            </p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${statusBadgeClass}`}>{proposal.status}</span>
        </div>

        {proposal.description && <p className="mt-5 whitespace-pre-wrap text-sm text-ink/80">{proposal.description}</p>}

        <hr className="my-6 border-ink/10" />

        {/* Guard banner */}
        <div
          className={`flex items-start gap-3 rounded-xl border p-3 text-sm font-semibold ${
            isSignatory ? "border-green-300 bg-green-50 text-green-900" : "border-ink/15 bg-neutral-50 text-ink/70"
          }`}
        >
          <span aria-hidden="true">{isSignatory ? "🛡️" : "🔒"}</span>
          <p>
            {decided
              ? `This request is ${proposal.status}.`
              : isSignatory && actorKind === "backup"
                ? `You can step in as backup: the ${active!.approver_role} stage is overdue or has nobody assigned. Your decision is recorded as a backup sign-off.`
                : isSignatory
                  ? `You are the assigned signatory (${active!.approver_role}). Review the request, then approve or reject it.`
                  : active
                    ? isSubmitter
                      ? `Waiting on the ${active.approver_role}. They've been notified, and you'll be notified when it moves.`
                      : `Waiting on the ${active.approver_role}. You are signed in as ${userRole}, so you can view this request but not decide it.`
                    : "No stage is waiting for a decision."}
          </p>
        </div>

        {error && <p role="alert" className="mt-4 text-sm font-bold text-red-700">{error}</p>}

        {!decided && (
          <div className="mt-5">
            <p className="mb-3 text-sm font-bold">Your decision</p>
            <div className="flex flex-wrap items-center gap-3">
              {(["approve", "reject"] as const).map((kind) => {
                const locked = !isSignatory;
                return (
                  <span
                    key={kind}
                    className="relative"
                    onMouseEnter={() => locked && setTip(kind)}
                    onMouseLeave={() => setTip(null)}
                    onFocus={() => locked && setTip(kind)}
                    onBlur={() => setTip(null)}
                  >
                    <button
                      type="button"
                      aria-disabled={locked}
                      disabled={busy !== null}
                      onClick={() => {
                        if (locked) return;
                        if (kind === "approve") act("approve");
                        else setDrawer((d) => !d);
                      }}
                      className={`inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-extrabold text-white transition active:scale-95 disabled:opacity-60 ${
                        kind === "approve" ? "bg-green-600" : "bg-brand"
                      } ${locked ? "cursor-not-allowed opacity-40" : "hover:opacity-90"}`}
                    >
                      {locked && <span aria-hidden="true">🔒</span>}
                      {kind === "approve" ? (busy === "approve" ? "Approving…" : "Approve") : "Reject"}
                    </button>
                    {tip === kind && (
                      <span role="tooltip" className="absolute left-0 top-full z-10 mt-2 w-60 rounded-md bg-ink px-3 py-2 text-xs font-semibold text-white shadow-lg">
                        Only assigned signatory can {kind} this request
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
            {!isSignatory && <p className="mt-3 text-xs font-bold text-ink/60">Locked: only the assigned signatory can approve or reject.</p>}

            {drawer && isSignatory && (
              <form
                className="mt-4 rounded-xl border border-ink/15 bg-neutral-50 p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (reasonOk) act("reject");
                }}
              >
                <label htmlFor="reason" className="mb-1 block text-sm font-bold">
                  Why are you rejecting this? <span className="text-brand">(required)</span>
                </label>
                <textarea
                  id="reason"
                  rows={4}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={`Tell ${submitterName} what needs to change so they can fix it and resubmit.`}
                  className="w-full rounded-lg border border-ink/25 bg-white p-3 text-sm outline-none focus:ring-4 focus:ring-brand/25"
                />
                <div className="mt-1 flex justify-between text-xs">
                  <p className={`font-bold ${reasonOk ? "text-ink/60" : "text-brand"}`}>At least 10 characters.</p>
                  <p className="text-ink/50">{reason.length}/300</p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="submit" disabled={!reasonOk || busy !== null} className="h-10 rounded-full bg-brand px-5 text-sm font-extrabold text-white disabled:opacity-40">
                    {busy === "reject" ? "Rejecting…" : "Confirm rejection"}
                  </button>
                  <button type="button" onClick={() => setDrawer(false)} className="h-10 rounded-full border border-ink px-5 text-sm font-extrabold hover:bg-neutral-100">
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {decided && (
          <div className="mt-5 rounded-xl border border-ink/15 p-4" aria-live="polite">
            <p className="text-base font-extrabold">
              {proposal.status === "approved" ? "Approved ✓" : "Rejected ✗"}
            </p>
            <p className="mt-1 text-sm text-ink/70">
              {proposal.status === "approved" ? "Every stage signed off on this request." : `Rejected at stage ${rejectedStage?.stage_order ?? "?"} (${rejectedStage?.approver_role ?? ""}).`}
            </p>
            {rejectedStage?.rejection_reason && (
              <blockquote className="mt-3 border-l-4 border-brand pl-3 text-sm italic text-ink/80">{rejectedStage.rejection_reason}</blockquote>
            )}
          </div>
        )}

        {canResubmit && (
          <form onSubmit={resubmit} className="mt-5 grid gap-3 rounded-xl border border-ink/15 bg-neutral-50 p-4">
            <div>
              <p className="text-sm font-extrabold">Fix it and resubmit</p>
              <p className="text-xs text-ink/60">
                Edit your proposal to address the feedback above. It goes back to stage 1 as revision{" "}
                {(proposal.revision ?? 1) + 1}; the earlier decisions stay in the history.
              </p>
            </div>
            <label htmlFor="resubmit-title" className="text-sm font-bold">Title</label>
            <input
              id="resubmit-title"
              value={editTitle}
              maxLength={150}
              onChange={(e) => setEditTitle(e.target.value)}
              className="h-10 rounded-lg border border-ink/25 bg-white px-3 text-sm outline-none focus:ring-4 focus:ring-brand/25"
            />
            <label htmlFor="resubmit-description" className="text-sm font-bold">Description</label>
            <textarea
              id="resubmit-description"
              rows={6}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="rounded-lg border border-ink/25 bg-white p-3 text-sm outline-none focus:ring-4 focus:ring-brand/25"
            />
            <div>
              <button type="submit" disabled={resubmitting} className="h-10 rounded-full bg-ink px-5 text-sm font-extrabold text-white disabled:opacity-40">
                {resubmitting ? "Resubmitting…" : "Resubmit proposal"}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* SIGN-OFF QUEUE */}
      <aside className="min-w-0 rounded-2xl border border-ink/15 bg-white p-6 shadow-sm lg:self-start" aria-labelledby="trail-title">
        <h2 id="trail-title" className="text-lg font-extrabold">Sign-off queue</h2>
        <p className="mt-1 text-sm text-ink/60">Each stage must finish before the next one starts.</p>
        <ol className="mt-5 grid gap-5">
          <li className="flex gap-3">
            <span className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-extrabold ${NODE.done}`}>1</span>
            <div>
              <p className="text-sm font-extrabold">Submitted</p>
              <p className="text-xs text-ink/60" suppressHydrationWarning>{submitterName} · {fmt(proposal.submitted_at ?? proposal.created_at)}</p>
            </div>
          </li>
          {routed.map((s, i) => {
            const state = s.status === "approved" ? "done" : s.status === "rejected" ? "rejected" : s.isActive ? "active" : "upcoming";
            return (
              <li key={s.id} className="flex gap-3">
                <span className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-extrabold ${NODE[state]}`}>{i + 2}</span>
                <div>
                  <p className="text-sm font-extrabold">
                    {s.approver_role} {s.status === "approved" ? "approved" : s.status === "rejected" ? "rejected" : ""}
                  </p>
                  <p className="text-xs text-ink/60" suppressHydrationWarning>
                    {s.status !== "pending" && s.approved_by
                      ? `${approverNames[s.approved_by] ?? "Unknown"}${s.decided_as === "backup" ? " (backup)" : ""} · ${fmt(s.approved_at)}`
                      : s.isActive
                        ? "Waiting for decision"
                        : s.isLocked
                          ? "Waiting on earlier stage"
                          : "Not reached"}
                  </p>
                </div>
              </li>
            );
          })}
          <li className="flex gap-3">
            <span className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-extrabold ${decided ? NODE.done : NODE.upcoming}`}>{routed.length + 2}</span>
            <div>
              <p className="text-sm font-extrabold">Request closed</p>
              <p className="text-xs text-ink/60">{decided ? `Final decision: ${proposal.status}` : "After the final decision"}</p>
            </div>
          </li>
        </ol>

        {events.length > 1 && (
          <div className="mt-6 border-t border-ink/10 pt-4">
            <h3 className="text-sm font-extrabold">History</h3>
            <ol className="mt-3 grid gap-3">
              {events.map((ev) => (
                <li key={ev.id} className="text-xs text-ink/70">
                  <p suppressHydrationWarning>
                    <strong className="text-ink">{EVENT_TEXT[ev.action]}</strong>
                    {ev.stage_order ? ` stage ${ev.stage_order}` : ""} · rev {ev.revision} ·{" "}
                    {(ev.actor_id && approverNames[ev.actor_id]) || "Unknown"}
                    {ev.as_role ? ` (${ev.as_role})` : ""} · {fmt(ev.created_at)}
                  </p>
                  {ev.reason && <p className="mt-0.5 italic">&ldquo;{ev.reason}&rdquo;</p>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </aside>
    </div>
  );
}
