"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { badge, initials, TONES } from "@/app/admin/ui";
import { formatBytes } from "@/lib/attachments";
import { kindOf, typeLabel } from "@/lib/filePreview";
import FileViewer, { useFileUrl } from "./FileViewer";
import { Icon } from "./Icons";
import {
  STATUS_LABEL,
  type ActiveItem,
  type PreviewSubmission,
  type ResolveUrl,
  type ReviewHandlers,
  type ReviewStatus,
} from "./types";

const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5252A] focus-visible:ring-offset-2";
const iconBtn = `grid size-9 shrink-0 place-items-center rounded-full border border-neutral-200 bg-white text-[#111111] transition hover:border-[#111111] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-neutral-200 ${ring}`;
const pill = `inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${ring}`;

export const STATUS_TONE: Record<ReviewStatus, string> = {
  pending: TONES.yellow,
  approved: TONES.green,
  revision_requested: TONES.orange,
  rejected: TONES.red,
};

export function StatusBadge({ status }: { status: ReviewStatus }) {
  return <span className={`${badge} whitespace-nowrap ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function Avatar({ name, url, size = "size-10" }: { name: string; url?: string | null; size?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (url && broken !== url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- small public avatar; a plain <img> is fine
      <img src={url} alt="" onError={() => setBroken(url)} className={`${size} shrink-0 rounded-full object-cover`} />
    );
  }
  return (
    <span aria-hidden="true" className={`${size} grid shrink-0 place-items-center rounded-full bg-[#111111] text-xs font-extrabold text-white`}>
      {initials(name)}
    </span>
  );
}

/** Keystrokes that belong to a text field must never be taken over by shortcuts. */
function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.getAttribute("role") === "textbox";
}

const fmtWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

type Notice = { submissionId: string; type: "success" | "error"; text: string } | null;

export default function SubmissionPreviewPanel({
  submissions,
  active,
  onActiveChange,
  resolveUrl,
  review,
  reviewNote,
  autoAdvance,
  onAutoAdvanceChange,
  keyboardEnabled,
  onMinimize,
  onClose,
}: {
  /** Only submissions that have at least one file; the order here is the order of ← / →. */
  submissions: PreviewSubmission[];
  active: ActiveItem;
  onActiveChange: (next: ActiveItem) => void;
  resolveUrl: ResolveUrl;
  /** Leave out for a read-only preview. */
  review?: ReviewHandlers | null;
  /** Shown instead of the review controls when they aren't available. */
  reviewNote?: string;
  autoAdvance: boolean;
  onAutoAdvanceChange: (on: boolean) => void;
  /** Turn the ← / → shortcuts off while the panel is hidden or minimized. */
  keyboardEnabled: boolean;
  onMinimize?: () => void;
  onClose: () => void;
}) {
  const index = submissions.findIndex((s) => s.id === active.submissionId);
  const submission = index >= 0 ? submissions[index] : null;
  const file = submission?.files.find((f) => f.id === active.fileId) ?? submission?.files[0] ?? null;

  /* remembered per submission, so coming back lands on the same attachment */
  const lastFile = useRef<Record<string, string>>({});

  const goTo = useCallback(
    (target: number) => {
      const next = submissions[target];
      if (!next || next.files.length === 0) return;
      const remembered = lastFile.current[next.id];
      const fileId = next.files.some((f) => f.id === remembered) ? remembered : next.files[0].id;
      onActiveChange({ submissionId: next.id, fileId });
    },
    [submissions, onActiveChange]
  );

  function pickFile(fileId: string) {
    if (!submission) return;
    lastFile.current[submission.id] = fileId;
    onActiveChange({ submissionId: submission.id, fileId });
  }

  /* ← / → between submissions, unless the reviewer is typing */
  useEffect(() => {
    if (!keyboardEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      goTo(index + (e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keyboardEnabled, goTo, index]);

  /* warm the signed URLs (and images) of the neighbours, so stepping through feels instant */
  useEffect(() => {
    for (const offset of [1, -1]) {
      const near = submissions[index + offset];
      const f = near?.files.find((x) => x.id === lastFile.current[near.id]) ?? near?.files[0];
      if (!f) continue;
      resolveUrl(f.id).then(
        (url) => {
          if (kindOf(f.name, f.mimeType) === "image") new Image().src = url;
        },
        () => {} // a problem with a neighbour is shown when the reviewer actually opens it
      );
    }
  }, [index, submissions, resolveUrl]);

  /* the URL for the file on screen */
  const [attempt, setAttempt] = useState(0);
  const url = useFileUrl(file?.id ?? "", resolveUrl, attempt);

  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function download() {
    if (!file || !submission) return;
    setDownloading(true);
    try {
      const href = await resolveUrl(file.id, { download: true });
      const a = document.createElement("a");
      a.href = href;
      a.rel = "noopener";
      document.body.append(a);
      a.click();
      a.remove();
    } catch (e) {
      setNotice({ submissionId: submission.id, type: "error", text: e instanceof Error ? e.message : "Could not download this file." });
    } finally {
      setDownloading(false);
    }
  }

  /* reviewer controls */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"approve" | "revision" | "reject" | "comment" | null>(null);
  const draft = submission ? (drafts[submission.id] ?? "") : "";
  const setDraft = (text: string) => submission && setDrafts((d) => ({ ...d, [submission.id]: text }));

  async function run(kind: "approve" | "revision" | "reject" | "comment") {
    if (!submission || !review) return;
    if (kind === "reject" && !window.confirm(`Reject ${submission.submitter.name}'s submission? They will be emailed your feedback.`)) return;
    const text = draft.trim();
    setBusy(kind);
    setNotice(null);
    try {
      if (kind === "comment") await review.onComment(submission.id, text);
      else await review.onDecide(submission.id, kind === "approve" ? "approved" : kind === "reject" ? "rejected" : "revision_requested", text);
      setDrafts((d) => ({ ...d, [submission.id]: "" }));
      setNotice({
        submissionId: submission.id,
        type: "success",
        text: kind === "approve" ? "Approved." : kind === "revision" ? "Revision requested." : kind === "reject" ? "Rejected." : "Feedback saved.",
      });
    } catch (e) {
      setNotice({ submissionId: submission.id, type: "error", text: e instanceof Error ? e.message : "Could not save. Please try again." });
    } finally {
      setBusy(null);
    }
  }

  if (!submission) return null;

  const first = submission.submitter.name.split(/\s+/)[0] || "the member";
  const kind = file ? kindOf(file.name, file.mimeType) : "other";
  const shownNotice = notice && notice.submissionId === submission.id ? notice : null;
  const canAct = !!review && submission.canReview;
  const revisionOk = draft.trim().length >= 10;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* ── who & where you are ── */}
      <header className="shrink-0 border-b border-neutral-200 px-4 pb-3 pt-4">
        <div className="flex items-start gap-3">
          <Avatar name={submission.submitter.name} url={submission.submitter.avatarUrl} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-extrabold leading-tight text-[#111111]" title={submission.submitter.name}>
              {submission.submitter.name}
            </h2>
            {submission.submitter.subtitle && <p className="truncate text-xs text-[#6b6b6b]">{submission.submitter.subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={() => goTo(index - 1)} disabled={index <= 0} aria-label="Previous submission" title="Previous submission (←)" className={iconBtn}>
              <Icon name="chevronLeft" />
            </button>
            <button type="button" onClick={() => goTo(index + 1)} disabled={index >= submissions.length - 1} aria-label="Next submission" title="Next submission (→)" className={iconBtn}>
              <Icon name="chevronRight" />
            </button>
            {onMinimize && (
              <button type="button" onClick={onMinimize} aria-label="Minimize preview" title="Minimize preview" className={`${iconBtn} ml-1`}>
                <Icon name="minimize" />
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Close preview" title="Close preview" className={onMinimize ? iconBtn : `${iconBtn} ml-1`}>
              <Icon name="close" />
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#6b6b6b]">
          <StatusBadge status={submission.status} />
          <span aria-live="polite" className="font-bold text-[#111111]">
            Submission {index + 1} of {submissions.length}
          </span>
          <span>Submitted {fmtWhen(submission.submittedAt)}</span>
        </div>

        {submission.files.length > 1 && (
          <ul aria-label="Attached files" className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {submission.files.map((f) => {
              const on = f.id === file?.id;
              return (
                <li key={f.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => pickFile(f.id)}
                    aria-pressed={on}
                    title={f.name}
                    className={`flex max-w-[11rem] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${ring} ${
                      on ? "border-[#111111] bg-[#111111] text-white" : "border-neutral-300 bg-white text-[#111111] hover:border-[#111111]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${f.status === "approved" ? "bg-green-500" : f.status === "revision_requested" ? "bg-orange-500" : f.status === "rejected" ? "bg-red-600" : "bg-neutral-300"}`}
                    />
                    <span className="truncate">{f.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </header>

      {/* ── the file ── */}
      {file ? (
        <>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-neutral-200 bg-[#FAFAFA] px-4 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-[#111111]" title={file.name}>
                {file.name}
              </p>
              <p className="truncate text-xs text-[#6b6b6b]">
                {formatBytes(file.sizeBytes)} · {typeLabel(file.name, file.mimeType)}
              </p>
            </div>
            {kind !== "office" && kind !== "other" && (
              <div className="flex shrink-0 gap-1.5">
                {url.status === "ready" && (
                  <a href={url.url} target="_blank" rel="noopener noreferrer" className={`${pill} border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] hover:border-[#111111]`}>
                    <Icon name="external" className="size-3.5" /> Open in new tab
                  </a>
                )}
                <button type="button" onClick={download} disabled={downloading} aria-label="Download original" className={`${pill} border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] hover:border-[#111111]`}>
                  <Icon name="download" className="size-3.5" /> {downloading ? "Preparing…" : "Download"}
                </button>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 bg-[#F6F6F6]">
            <FileViewer file={file} url={url} onRetry={() => setAttempt((a) => a + 1)} onDownload={download} downloading={downloading} />
          </div>
        </>
      ) : (
        <p className="grid flex-1 place-items-center p-6 text-sm text-[#6b6b6b]">This submission has no files.</p>
      )}

      {/* ── reviewer controls ── */}
      <footer className="max-h-[48%] shrink-0 overflow-y-auto border-t border-neutral-200 bg-white px-4 py-3">
        {submission.feedback && (
          <div className="mb-3 rounded-2xl border-l-4 border-[#E5252A] bg-[#F6F6F6] px-3.5 py-2.5">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#6b6b6b]">
              Latest feedback{submission.feedback.by ? ` · ${submission.feedback.by}` : ""} · {fmtWhen(submission.feedback.at)}
            </p>
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-[13px] text-[#111111]">{submission.feedback.text}</p>
          </div>
        )}

        {shownNotice && (
          <p
            role={shownNotice.type === "error" ? "alert" : "status"}
            className={`mb-3 rounded-xl px-3 py-2 text-[13px] font-semibold ${
              shownNotice.type === "error" ? "border border-red-200 bg-red-50 text-red-800" : "border border-green-200 bg-green-50 text-green-800"
            }`}
          >
            {shownNotice.text}
          </p>
        )}

        {canAct ? (
          <div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="review-feedback" className="text-[13px] font-bold text-[#111111]">
                Feedback for {first}
                <span className="ml-1.5 text-xs font-medium text-[#6b6b6b]">
                  · applies to {submission.files.length === 1 ? "this file" : `all ${submission.files.length} files`}
                </span>
              </label>
              <span className="text-xs text-[#6b6b6b]">{draft.length}/1000</span>
            </div>
            <textarea
              id="review-feedback"
              rows={2}
              maxLength={1000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={busy !== null}
              placeholder="Required (10+ characters) when requesting a revision or rejecting. Optional otherwise."
              className="mt-1.5 w-full resize-y rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-neutral-900 focus:ring-2 focus:ring-[#E5252A]/40 disabled:bg-neutral-100"
            />
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => run("approve")} disabled={busy !== null} className={`${pill} bg-green-600 text-white hover:bg-green-700`}>
                <Icon name="check" /> {busy === "approve" ? "Approving…" : "Approve"}
              </button>
              <button
                type="button"
                onClick={() => run("revision")}
                disabled={busy !== null || !revisionOk}
                title={revisionOk ? undefined : "Add at least 10 characters of feedback first"}
                className={`${pill} bg-[#E5252A] text-white hover:brightness-90`}
              >
                {busy === "revision" ? "Sending…" : "Request revision"}
              </button>
              <button
                type="button"
                onClick={() => run("reject")}
                disabled={busy !== null || !revisionOk}
                title={revisionOk ? undefined : "Add at least 10 characters of feedback first"}
                className={`${pill} border border-red-300 bg-white text-red-700 hover:border-red-600 hover:bg-red-50`}
              >
                {busy === "reject" ? "Rejecting…" : "Reject"}
              </button>
              <button type="button" onClick={() => run("comment")} disabled={busy !== null || draft.trim().length === 0} className={`${pill} border border-neutral-300 bg-white text-[#111111] hover:border-[#111111]`}>
                {busy === "comment" ? "Saving…" : "Add feedback"}
              </button>
            </div>
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-[#6b6b6b]" title="Shortcuts: ← / → switch submission (not while typing)">
              <input type="checkbox" checked={autoAdvance} onChange={(e) => onAutoAdvanceChange(e.target.checked)} className="size-4 accent-[#E5252A]" />
              Go to the next submission after deciding
            </label>
          </div>
        ) : (
          <p className="text-[13px] text-[#6b6b6b]">{reviewNote ?? (review ? "You can view this submission but not review it." : "Preview only.")}</p>
        )}
      </footer>
    </div>
  );
}
