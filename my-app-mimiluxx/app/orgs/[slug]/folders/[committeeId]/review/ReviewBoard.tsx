"use client";

import { useCallback, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { emailReviewDecision } from "@/app/actions/notify";
import { formatBytes } from "@/lib/attachments";
import { FileUrlError, getFileUrl } from "@/lib/filePreview";
import { MEMBER_FILES_BUCKET } from "@/lib/memberFiles";
import { formatDate } from "@/app/admin/ui";
import ReviewDock, { type DockMode } from "@/components/review/ReviewDock";
import SubmissionPreviewPanel, { Avatar, StatusBadge } from "@/components/review/SubmissionPreviewPanel";
import { Icon } from "@/components/review/Icons";
import type {
  ActiveItem,
  DecisionStatus,
  PreviewSubmission,
  ResolveUrl,
  ReviewHandlers,
  ReviewStatus,
} from "@/components/review/types";

export type BoardMember = {
  userId: string;
  name: string;
  /** Shown under the name, e.g. their role. */
  role: string;
  avatarUrl: string | null;
  /** The signed-in person may review this member's files (leads, never their own). */
  canReview: boolean;
};

export type BoardFile = {
  id: string;
  ownerId: string;
  path: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
};

export type BoardReview = {
  fileId: string;
  status: ReviewStatus;
  feedback: string | null;
  reviewedBy: string | null;
  reviewedAt: string;
};

const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5252A] focus-visible:ring-offset-2";
const pillDark = `inline-flex items-center justify-center gap-2 rounded-full bg-[#111111] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-40 ${ring}`;
const pillOutline = `inline-flex items-center justify-center gap-2 rounded-full border border-neutral-300 bg-white px-4 py-2 text-[13px] font-bold text-[#111111] transition hover:border-[#111111] disabled:cursor-not-allowed disabled:opacity-40 ${ring}`;

function friendlyError(message: string): string {
  // Check the permission case first: its message also names the table.
  if (/row-level|violates|permission denied/i.test(message)) return "You don't have permission to review this submission.";
  if (/relation .*does not exist|could not find the table|schema cache/i.test(message)) {
    return "Reviews aren't set up yet. Run supabase/migrations/016_file_reviews.sql in the Supabase SQL Editor.";
  }
  return message;
}

/** One status for a whole submission, from its files. */
function rollUp(statuses: ReviewStatus[]): ReviewStatus {
  if (statuses.some((s) => s === "rejected")) return "rejected";
  if (statuses.some((s) => s === "revision_requested")) return "revision_requested";
  if (statuses.length > 0 && statuses.every((s) => s === "approved")) return "approved";
  return "pending";
}

export default function ReviewBoard({
  organizationId,
  members,
  files,
  reviews: initialReviews,
  reviewsError,
  names,
}: {
  organizationId: string;
  members: BoardMember[];
  files: BoardFile[];
  reviews: BoardReview[];
  /** Set when the review table couldn't be read (usually: migration 016 not run). Previewing still works. */
  reviewsError: string | null;
  /** user id → display name, for "feedback by". */
  names: Record<string, string>;
}) {
  const [supabase] = useState(() => createClient());
  const [reviews, setReviews] = useState<Record<string, BoardReview>>(() => Object.fromEntries(initialReviews.map((r) => [r.fileId, r])));
  const [mode, setMode] = useState<DockMode>("closed");
  const [active, setActive] = useState<ActiveItem | null>(null);
  const [autoAdvance, setAutoAdvance] = useState(true);

  const filesById = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const filesByOwner = useMemo(() => {
    const m = new Map<string, BoardFile[]>();
    for (const f of files) m.set(f.ownerId, [...(m.get(f.ownerId) ?? []), f]);
    return m;
  }, [files]);

  /* everyone who has submitted something, in list order: this is the ← / → order */
  const submissions = useMemo<PreviewSubmission[]>(
    () =>
      members
        .filter((m) => (filesByOwner.get(m.userId)?.length ?? 0) > 0)
        .map((m) => {
          const own = filesByOwner.get(m.userId)!;
          const previewFiles = own.map((f) => ({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            uploadedAt: f.createdAt,
            status: reviews[f.id]?.status ?? ("pending" as const),
          }));
          const latest = own
            .map((f) => reviews[f.id])
            .filter((r): r is BoardReview => !!r && !!r.feedback)
            .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt))[0];
          return {
            id: m.userId,
            submitter: { name: m.name, subtitle: m.role, avatarUrl: m.avatarUrl },
            files: previewFiles,
            status: rollUp(previewFiles.map((f) => f.status)),
            submittedAt: own.reduce((acc, f) => (f.createdAt > acc ? f.createdAt : acc), own[0].createdAt),
            feedback: latest ? { text: latest.feedback!, by: latest.reviewedBy ? (names[latest.reviewedBy] ?? null) : null, at: latest.reviewedAt } : null,
            canReview: m.canReview,
          };
        }),
    [members, filesByOwner, reviews, names]
  );

  const resolveUrl = useCallback<ResolveUrl>(
    (fileId, opts) => {
      const f = filesById.get(fileId);
      if (!f) return Promise.reject(new FileUrlError("missing", "This file is no longer in the list."));
      return getFileUrl(supabase, MEMBER_FILES_BUCKET, f.path, opts?.download ? { download: f.name } : {});
    },
    [supabase, filesById]
  );

  /* ── persisting decisions ── */

  const save = useCallback(
    async (ownerId: string, pick: (f: BoardFile) => { status: ReviewStatus; feedback: string | null }) => {
      const own = filesByOwner.get(ownerId) ?? [];
      if (own.length === 0) throw new Error("This submission has no files.");
      const rows = own.map((f) => ({ file_id: f.id, organization_id: organizationId, owner_id: ownerId, ...pick(f) }));
      const { data, error } = await supabase
        .from("member_file_reviews")
        .upsert(rows, { onConflict: "file_id" })
        .select("file_id, status, feedback, reviewed_by, reviewed_at");
      if (error) throw new Error(friendlyError(error.message));
      setReviews((prev) => {
        const next = { ...prev };
        for (const r of data ?? []) {
          next[r.file_id as string] = {
            fileId: r.file_id as string,
            status: r.status as ReviewStatus,
            feedback: (r.feedback as string | null) ?? null,
            reviewedBy: (r.reviewed_by as string | null) ?? null,
            reviewedAt: r.reviewed_at as string,
          };
        }
        return next;
      });
    },
    [supabase, organizationId, filesByOwner]
  );

  const review: ReviewHandlers | null = reviewsError
    ? null
    : {
        onDecide: async (ownerId: string, status: DecisionStatus, feedback: string) => {
          const text = feedback.trim();
          if ((status === "revision_requested" || status === "rejected") && text.length < 10) throw new Error("Please give feedback of at least 10 characters.");
          await save(ownerId, () => ({ status, feedback: text || null }));
          // Tell the submitter. Runs in the background and can never fail the review itself.
          void emailReviewDecision(organizationId, ownerId).catch(() => {});
          if (autoAdvance) {
            const i = submissions.findIndex((s) => s.id === ownerId);
            const next = submissions[i + 1];
            if (next) setActive({ submissionId: next.id, fileId: next.files[0].id });
          }
        },
        onComment: async (ownerId: string, text: string) => {
          await save(ownerId, (f) => ({ status: reviews[f.id]?.status ?? "pending", feedback: text.trim() || null }));
        },
      };

  /* ── opening the panel ── */

  function openSubmission(ownerId: string, fileId?: string) {
    const first = filesByOwner.get(ownerId)?.[0];
    if (!first) return;
    setActive({ submissionId: ownerId, fileId: fileId ?? first.id });
    setMode("open");
  }

  function startReviewing() {
    const target = submissions.find((s) => s.status === "pending") ?? submissions[0];
    if (target) openSubmission(target.id);
  }

  const counts = {
    submitted: submissions.length,
    pending: submissions.filter((s) => s.status === "pending").length,
    approved: submissions.filter((s) => s.status === "approved").length,
    revision: submissions.filter((s) => s.status === "revision_requested").length,
    rejected: submissions.filter((s) => s.status === "rejected").length,
  };
  const activeSub = submissions.find((s) => s.id === active?.submissionId);
  const activeIndex = activeSub ? submissions.indexOf(activeSub) : -1;

  return (
    <div className="flex items-start gap-6">
      {/* ── the list ── */}
      <section aria-labelledby="subs-title" className="min-w-0 flex-1 rounded-3xl bg-[#F6F6F6] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="subs-title" className="text-lg font-extrabold tracking-tight text-[#111111]">
              Submissions
            </h2>
            <p className="mt-1 text-[13px] text-[#6b6b6b]">
              {counts.submitted} of {members.length} member{members.length === 1 ? "" : "s"} submitted · {counts.pending} pending · {counts.approved} approved · {counts.revision} need revision · {counts.rejected} rejected
            </p>
          </div>
          <button type="button" onClick={startReviewing} disabled={submissions.length === 0} className={pillDark}>
            <Icon name="panel" /> {counts.pending > 0 ? "Start reviewing" : "Open first"}
          </button>
        </div>

        {reviewsError && (
          <p role="status" className="mt-4 rounded-xl border border-yellow-200 bg-yellow-50 px-4 py-3 text-[13px] text-yellow-900">
            You can preview every file, but approving and leaving feedback is switched off: {friendlyError(reviewsError)}
          </p>
        )}

        {members.length === 0 ? (
          <p className="mt-5 rounded-2xl bg-white px-5 py-8 text-center text-sm text-[#6b6b6b]">No members in this committee yet.</p>
        ) : (
          <ul className="mt-5 space-y-2.5">
            {members.map((m) => {
              const sub = submissions.find((s) => s.id === m.userId);
              const isActive = mode !== "closed" && active?.submissionId === m.userId;
              return (
                <li
                  key={m.userId}
                  aria-current={isActive ? "true" : undefined}
                  className={`rounded-2xl bg-white px-4 py-3 transition ${isActive ? "ring-2 ring-[#E5252A]" : ""}`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <Avatar name={m.name} url={m.avatarUrl} size="size-9" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-extrabold text-[#111111]">{m.name}</p>
                      <p className="truncate text-xs text-[#6b6b6b]">
                        {m.role}
                        {sub?.submittedAt ? ` · last upload ${formatDate(sub.submittedAt)}` : ""}
                      </p>
                    </div>
                    {sub ? (
                      <>
                        <StatusBadge status={sub.status} />
                        <button type="button" onClick={() => openSubmission(m.userId)} className={pillOutline}>
                          Preview
                        </button>
                      </>
                    ) : (
                      <span className="text-xs font-semibold text-[#9a9a9a]">No files submitted</span>
                    )}
                  </div>

                  {sub && (
                    <ul aria-label={`Files from ${m.name}`} className="mt-2.5 flex flex-wrap gap-1.5">
                      {sub.files.map((f) => (
                        <li key={f.id}>
                          <button
                            type="button"
                            onClick={() => openSubmission(m.userId, f.id)}
                            aria-label={`Preview ${f.name}`}
                            title={`Preview ${f.name} (${formatBytes(f.sizeBytes)})`}
                            className={`flex max-w-[14rem] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${ring} ${
                              isActive && active?.fileId === f.id
                                ? "border-[#111111] bg-[#111111] text-white"
                                : "border-neutral-200 bg-[#FAFAFA] text-[#111111] hover:border-[#111111]"
                            }`}
                          >
                            <Icon name="file" className="size-3.5 shrink-0" />
                            <span className="truncate">{f.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ── the preview pane ── */}
      {active && activeSub && (
        <ReviewDock
          mode={mode}
          onModeChange={setMode}
          tabLabel={activeSub.submitter.name}
          tabHint={`${activeIndex + 1} of ${submissions.length}`}
        >
          {({ overlay }) => (
            <SubmissionPreviewPanel
              submissions={submissions}
              active={active}
              onActiveChange={setActive}
              resolveUrl={resolveUrl}
              review={review}
              reviewNote={reviewsError ? "Review actions aren't available until migration 016 is run." : undefined}
              autoAdvance={autoAdvance}
              onAutoAdvanceChange={setAutoAdvance}
              keyboardEnabled={mode === "open"}
              onMinimize={overlay ? undefined : () => setMode("minimized")}
              onClose={() => setMode("closed")}
            />
          )}
        </ReviewDock>
      )}
    </div>
  );
}
