/**
 * What the preview panel needs to know. It is deliberately independent of where files live
 * (which bucket, which table): the host screen maps its own rows into these shapes and hands
 * the panel a `ResolveUrl` function. That keeps the panel reusable for any kind of submission.
 */

export type ReviewStatus = "pending" | "approved" | "revision_requested" | "rejected";

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  pending: "Pending review",
  approved: "Approved",
  revision_requested: "Needs revision",
  rejected: "Rejected",
};

export type PreviewFile = {
  id: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number;
  /** ISO timestamp of the upload. */
  uploadedAt: string;
  status: ReviewStatus;
};

export type SubmissionFeedback = {
  text: string;
  /** Display name of the reviewer, if known. */
  by: string | null;
  at: string;
};

export type PreviewSubmission = {
  id: string;
  submitter: { name: string; subtitle?: string; avatarUrl?: string | null };
  files: PreviewFile[];
  /** Roll-up of the files' statuses. */
  status: ReviewStatus;
  /** When the latest file arrived. */
  submittedAt: string | null;
  feedback: SubmissionFeedback | null;
  /** May the signed-in person approve / request revision / comment on this one? */
  canReview: boolean;
};

export type ActiveItem = { submissionId: string; fileId: string };

/** Returns a URL the browser can load. Throws FileUrlError (lib/filePreview) when it can't. */
export type ResolveUrl = (fileId: string, opts?: { download?: boolean }) => Promise<string>;

export type DecisionStatus = Exclude<ReviewStatus, "pending">;

export type ReviewHandlers = {
  /** Approve, request revision or reject the whole submission. Throw an Error to show a message. */
  onDecide: (submissionId: string, status: DecisionStatus, feedback: string) => Promise<void>;
  /** Leave a comment without changing the status. */
  onComment: (submissionId: string, text: string) => Promise<void>;
};
