import { ORG_LEADERSHIP_ROLES, ORG_MANAGER_ROLES } from "@/lib/types/roles";

/**
 * Who the signed-in person is inside one organization. These helpers decide what
 * the folder pages show; the database enforces the same rules (010_member_files.sql).
 */
export type OrgAccess = {
  userId: string;
  isAdmin: boolean;
  /** Their role in this organization, or null if they only have access as an Admin. */
  role: string | null;
  /** Every committee they belong to in this organization. */
  committeeIds: string[];
  /** The committees they lead. */
  headOfIds: string[];
};

/** Admins and President / Adviser / Vice President / Secretary. */
export function isLeadership(a: OrgAccess): boolean {
  return a.isAdmin || (!!a.role && (ORG_LEADERSHIP_ROLES as string[]).includes(a.role));
}

/** Leadership can open every committee; everyone else only the ones they belong to. */
export function canOpenCommittee(a: OrgAccess, committeeId: string): boolean {
  return isLeadership(a) || a.committeeIds.includes(committeeId);
}

/** The head of this committee, or anyone in leadership. */
export function isCommitteeLead(a: OrgAccess, committeeId: string): boolean {
  return isLeadership(a) || a.headOfIds.includes(committeeId);
}

/** Your own folder, or the folder of someone in a committee you lead. */
export function canOpenMemberFolder(a: OrgAccess, ownerId: string, ownerCommitteeId: string): boolean {
  return a.userId === ownerId || isCommitteeLead(a, ownerCommitteeId);
}

/**
 * Run the organization: edit its profile, manage every committee, invite and remove
 * people, assign roles. President, Adviser (Coordinator) or an Admin.
 * Keep in sync with is_org_manager() in 015_org_hub.sql.
 */
export function isOrgManager(a: OrgAccess): boolean {
  return a.isAdmin || (!!a.role && (ORG_MANAGER_ROLES as string[]).includes(a.role));
}

/** The head of this committee. */
export function isHeadOf(a: OrgAccess, committeeId: string): boolean {
  return a.headOfIds.includes(committeeId);
}

/** May rename / describe this committee and add or remove its (non-head) members. */
export function canEditCommittee(a: OrgAccess, committeeId: string): boolean {
  return isOrgManager(a) || isHeadOf(a, committeeId);
}

/** May post organization announcements (same rule as can_post_announcement() in 014). */
export function canPostAnnouncements(a: OrgAccess): boolean {
  return isLeadership(a) || a.headOfIds.length > 0;
}

/**
 * May open the accountability matrix: leadership, or the head of at least one committee
 * (the database only returns the committees they lead). Same rule as
 * get_accountability_matrix() in 018_accountability_matrix.sql.
 */
export function canViewMatrix(a: OrgAccess): boolean {
  return isLeadership(a) || a.role === "Committee Head";
}
