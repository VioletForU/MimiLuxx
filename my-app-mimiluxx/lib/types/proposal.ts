import type { UserRole } from "@/lib/types/roles";

export type ProposalStatus = "pending" | "approved" | "rejected" | "revision_requested";

export type ApprovalStage = {
  id: string;
  proposal_id: string;
  stage_order: number;
  approver_role: UserRole;
  status: ProposalStatus;
  approved_by: string | null;
  approved_at: string | null;
  /** The reason given when this stage rejected, or asked for a revision. */
  rejection_reason?: string | null;
};

export type Proposal = {
  id: string;
  title: string;
  description: string | null;
  submitted_by: string;
  status: ProposalStatus;
  current_stage: number;
  /** How many times an approver sent it back for changes. */
  revision_count?: number;
  /** When the author last resubmitted it (sign-off timing restarts from here). */
  resubmitted_at?: string | null;
  created_at: string;
  updated_at: string;
};

/** One time an approver sent a proposal back for changes (proposal_revision_log). */
export type ProposalRevision = {
  id: string;
  proposal_id: string;
  round: number;
  stage_order: number;
  approver_role: string;
  requested_by: string | null;
  feedback: string;
  requested_at: string;
  resubmitted_at: string | null;
};
