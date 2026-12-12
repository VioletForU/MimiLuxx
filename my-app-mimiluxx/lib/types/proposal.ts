import type { UserRole } from "@/lib/types/roles";

export type ProposalStatus = "pending" | "approved" | "rejected";

export type ApprovalStage = {
  id: string;
  proposal_id: string;
  stage_order: number;
  approver_role: UserRole;
  status: ProposalStatus;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason?: string | null;
  /** When this stage began waiting (set by the database; null until it is reached). */
  started_at?: string | null;
  /** "holder" = the assigned role decided; "backup" = the backup role stepped in. */
  decided_as?: "holder" | "backup" | null;
};

export type ProposalEvent = {
  id: string;
  proposal_id: string;
  revision: number;
  stage_order: number | null;
  actor_id: string | null;
  action: "submitted" | "approved" | "rejected" | "resubmitted";
  as_role: string | null;
  reason: string | null;
  created_at: string;
};

export type Proposal = {
  id: string;
  title: string;
  description: string | null;
  submitted_by: string;
  status: ProposalStatus;
  current_stage: number;
  organization_id?: string | null;
  committee_id?: string | null;
  /** Goes up by one each time a rejected proposal is resubmitted. */
  revision?: number;
  submitted_at?: string;
  created_at: string;
  updated_at: string;
};
