"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Proposal, ApprovalStage, ProposalRevision } from "@/lib/types/proposal";
import { routeStages } from "@/lib/stageRouting";

type Stage = ApprovalStage & { rejection_reason?: string | null };

function fmt(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const NODE: Record<string, string> = {
  done: "bg-green-600 text-white border-green-600",
  rejected: "bg-red-600 text-white border-red-600",
  revision: "bg-orange-500 text-white border-orange-500",
  active: "bg-brand text-white border-brand ring-4 ring-brand/20",
  upcoming: "bg-white text-ink/50 border-ink/25",
};

export default function ApprovalTracker({
  proposal,
  stages,
  userRole,
  submitterName,
  submitterRole,
  approverNames,
  statusBadgeClass,
  isAuthor,
  revisions,
}: {
  proposal: Proposal;
  stages: Stage[];
  userRole: string;
  submitterName: string;
  submitterRole: string;
  approverNames: Record<string, string>;
  statusBadgeClass: string;
  /** Is the signed-in person the one who submitted this proposal? */
  isAuthor: boolean;
  /** Every time an approver sent it back, oldest first. */
  revisions: ProposalRevision[];
}) {
  const router = useRouter();
  const routed = routeStages(proposal, stages) as (ReturnType<typeof routeStages>[number] & { rejection_reason?: string | null })[];
  const active = routed.find((s) => s.isActive) ?? null;
  const isSignatory = !!active && active.approver_role === userRole;
  const revisionPending = proposal.status === "revision_requested";
  const decided = proposal.status === "approved" || proposal.status === "rejected";

  const [drawer, setDrawer] = useState<null | "reject" | "revision">(null);
  const [reason, setReason] = useState("");
  const [tip, setTip] = useState<"approve" | "revision" | "reject" | null>(null);
  const [busy, setBusy] = useState<"approve" | "revision" | "reject" | "resubmit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Author's edit form (only used while a revision is requested).
  const [newTitle, setNewTitle] = useState(proposal.title);
  const [newDescription, setNewDescription] = useState(proposal.description ?? "");

  async function resubmit() {
    setError(null);
    if (!newTitle.trim()) {
      setError("Give your proposal a title.");
      return;
    }
    setBusy("resubmit");
    const res = await fetch(`/api/proposals/${proposal.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle, description: newDescription }),
    });
    setBusy(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not resubmit this proposal.");
      return;
    }
    router.refresh();
  }

  async function act(action: "approve" | "reject" | "request_revision") {
    if (!active) return;
    setError(null);
    setBusy(action === "request_revision" ? "revision" : action);
    const res = await fetch(`/api/proposals/${proposal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stageId: active.id, action, reason: action !== "approve" ? reason.trim() : undefined }),
    });
    setBusy(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not update this request.");
      return;
    }
    setDrawer(null);
    setReason("");
    router.refresh();
  }

  const reasonOk = reason.trim().length >= 10;
  const rejectedStage = routed.find((s) => s.status === "rejected");
  const revisionStage = routed.find((s) => s.status === "revision_requested");
  const latestRevision = revisions.length > 0 ? revisions[revisions.length - 1] : null;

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
            <p className="text-sm text-ink/60" suppressHydrationWarning>Submitted {fmt(proposal.created_at)}</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${statusBadgeClass}`}>{proposal.status.replace("_", " ")}</span>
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
              : revisionPending
                ? isAuthor
                  ? "Changes were requested. Update your proposal below and resubmit it."
                  : `Waiting for ${submitterName} to revise and resubmit.`
                : isSignatory
                ? `You are the assigned signatory (${active!.approver_role}). Review the request, then approve it, ask for changes, or reject it.`
                : active
                  ? `Waiting on the ${active.approver_role}. You are signed in as ${userRole}, so you can view this request but not decide it.`
                  : "No stage is waiting for a decision."}
          </p>
        </div>

        {error && <p role="alert" className="mt-4 text-sm font-bold text-red-700">{error}</p>}

        {!decided && !revisionPending && (
          <div className="mt-5">
            <p className="mb-3 text-sm font-bold">Your decision</p>
            <div className="flex flex-wrap items-center gap-3">
              {(["approve", "revision", "reject"] as const).map((kind) => {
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
                        else setDrawer((d) => (d === kind ? null : kind));
                      }}
                      className={`inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-extrabold text-white transition active:scale-95 disabled:opacity-60 ${
                        kind === "approve" ? "bg-green-600" : kind === "revision" ? "bg-orange-500" : "bg-brand"
                      } ${locked ? "cursor-not-allowed opacity-40" : "hover:opacity-90"}`}
                    >
                      {locked && <span aria-hidden="true">🔒</span>}
                      {kind === "approve" ? (busy === "approve" ? "Approving…" : "Approve") : kind === "revision" ? "Request revision" : "Reject"}
                    </button>
                    {tip === kind && (
                      <span role="tooltip" className="absolute left-0 top-full z-10 mt-2 w-60 rounded-md bg-ink px-3 py-2 text-xs font-semibold text-white shadow-lg">
                        Only the assigned signatory can {kind === "revision" ? "request a revision of" : kind} this request
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
            {!isSignatory && <p className="mt-3 text-xs font-bold text-ink/60">Locked: only the assigned signatory can approve, request a revision, or reject.</p>}

            {drawer && isSignatory && !revisionPending && (
              <form
                className="mt-4 rounded-xl border border-ink/15 bg-neutral-50 p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (reasonOk) act(drawer === "revision" ? "request_revision" : "reject");
                }}
              >
                <label htmlFor="reason" className="mb-1 block text-sm font-bold">
                  {drawer === "revision" ? "What should change?" : "Why are you rejecting this?"} <span className="text-brand">(required)</span>
                </label>
                <textarea
                  id="reason"
                  rows={4}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    drawer === "revision"
                      ? `Tell ${submitterName} exactly what to change. They can edit the proposal and resubmit it; sign-off then starts again.`
                      : `Tell ${submitterName} why this is being rejected.`
                  }
                  className="w-full rounded-lg border border-ink/25 bg-white p-3 text-sm outline-none focus:ring-4 focus:ring-brand/25"
                />
                <div className="mt-1 flex justify-between text-xs">
                  <p className={`font-bold ${reasonOk ? "text-ink/60" : "text-brand"}`}>At least 10 characters.</p>
                  <p className="text-ink/50">{reason.length}/300</p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="submit" disabled={!reasonOk || busy !== null} className={`h-10 rounded-full px-5 text-sm font-extrabold text-white disabled:opacity-40 ${drawer === "revision" ? "bg-orange-500" : "bg-brand"}`}>
                    {drawer === "revision" ? (busy === "revision" ? "Sending…" : "Send back for revision") : busy === "reject" ? "Rejecting…" : "Confirm rejection"}
                  </button>
                  <button type="button" onClick={() => setDrawer(null)} className="h-10 rounded-full border border-ink px-5 text-sm font-extrabold hover:bg-neutral-100">
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {revisionPending && (
          <div className="mt-5 rounded-xl border border-orange-300 bg-orange-50 p-4" aria-live="polite">
            <p className="text-base font-extrabold">Revision requested</p>
            <p className="mt-1 text-sm text-ink/70">
              {revisionStage ? `${revisionStage.approver_role} (${approverNames[revisionStage.approved_by ?? ""] ?? "approver"}) asked for changes` : "An approver asked for changes"}
              {latestRevision ? ` · round ${latestRevision.round}` : ""}.
            </p>
            {(latestRevision?.feedback || revisionStage?.rejection_reason) && (
              <blockquote className="mt-3 border-l-4 border-orange-500 pl-3 text-sm italic text-ink/80">
                {latestRevision?.feedback ?? revisionStage?.rejection_reason}
              </blockquote>
            )}

            {isAuthor && (
              <form
                className="mt-4 grid gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void resubmit();
                }}
              >
                <div>
                  <label htmlFor="rev-title" className="mb-1 block text-sm font-bold">Proposal title</label>
                  <input
                    id="rev-title"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    disabled={busy !== null}
                    className="w-full rounded-lg border border-ink/25 bg-white p-3 text-sm outline-none focus:ring-4 focus:ring-brand/25"
                  />
                </div>
                <div>
                  <label htmlFor="rev-desc" className="mb-1 block text-sm font-bold">Description</label>
                  <textarea
                    id="rev-desc"
                    rows={8}
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    disabled={busy !== null}
                    className="w-full rounded-lg border border-ink/25 bg-white p-3 text-sm outline-none focus:ring-4 focus:ring-brand/25"
                  />
                </div>
                <div>
                  <button type="submit" disabled={busy !== null} className="h-11 rounded-full bg-brand px-6 text-sm font-extrabold text-white hover:opacity-90 disabled:opacity-40">
                    {busy === "resubmit" ? "Resubmitting…" : "Resubmit for approval"}
                  </button>
                  <p className="mt-2 text-xs text-ink/60">Sign-off starts again from the first approver, who will be emailed.</p>
                </div>
              </form>
            )}
          </div>
        )}

        {revisions.length > 0 && (
          <div className="mt-5">
            <p className="mb-2 text-sm font-bold">Revision history</p>
            <ol className="grid gap-2">
              {revisions.map((r) => (
                <li key={r.id} className="rounded-xl border border-ink/15 p-3 text-sm">
                  <p className="font-bold">
                    Round {r.round} · {r.approver_role}
                    <span className="ml-2 font-normal text-ink/60" suppressHydrationWarning>
                      {r.requested_by ? `${approverNames[r.requested_by] ?? "Approver"} · ` : ""}
                      {fmt(r.requested_at)}
                    </span>
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-ink/80">{r.feedback}</p>
                  <p className="mt-1 text-xs font-bold text-ink/60" suppressHydrationWarning>
                    {r.resubmitted_at ? `Resubmitted ${fmt(r.resubmitted_at)}` : "Not resubmitted yet"}
                  </p>
                </li>
              ))}
            </ol>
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
              <p className="text-xs text-ink/60" suppressHydrationWarning>{submitterName} · {fmt(proposal.created_at)}</p>
            </div>
          </li>
          {routed.map((s, i) => {
            const state = s.status === "approved" ? "done" : s.status === "rejected" ? "rejected" : s.status === "revision_requested" ? "revision" : s.isActive ? "active" : "upcoming";
            return (
              <li key={s.id} className="flex gap-3">
                <span className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-extrabold ${NODE[state]}`}>{i + 2}</span>
                <div>
                  <p className="text-sm font-extrabold">
                    {s.approver_role} {s.status === "approved" ? "approved" : s.status === "rejected" ? "rejected" : s.status === "revision_requested" ? "asked for changes" : ""}
                  </p>
                  <p className="text-xs text-ink/60" suppressHydrationWarning>
                    {s.status !== "pending" && s.approved_by
                      ? `${approverNames[s.approved_by] ?? "Unknown"} · ${fmt(s.approved_at)}`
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
      </aside>
    </div>
  );
}
