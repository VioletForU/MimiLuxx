import type { SupabaseClient } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/types/roles";

type Supabase = SupabaseClient;

export type ProposalOrgOption = {
  id: string;
  name: string;
  slug: string;
  /** The person's role in THIS organization (this decides their approval route). */
  role: UserRole;
  /** Committees they can submit for: their own, or every committee for leadership. */
  committees: { id: string; name: string; hasHead: boolean }[];
};

const LEADERSHIP: string[] = ["President", "Adviser", "Vice President", "Secretary"];

/** Organizations (with committees) the person can submit a proposal to. */
export async function listProposalOrgs(supabase: Supabase, userId: string): Promise<ProposalOrgOption[]> {
  const { data: memberships } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", userId);
  if (!memberships?.length) return [];

  const orgIds = memberships.map((m) => m.organization_id as string);
  const [{ data: orgs }, { data: committees }, { data: mine }, { data: heads }] = await Promise.all([
    supabase.from("organizations").select("id, name, slug").in("id", orgIds).order("name"),
    supabase.from("committees").select("id, name, organization_id").in("organization_id", orgIds).order("name"),
    supabase.from("committee_memberships").select("committee_id").eq("user_id", userId),
    supabase.from("committee_memberships").select("committee_id").in("organization_id", orgIds).eq("is_head", true),
  ]);
  const myCommittees = new Set((mine ?? []).map((r) => r.committee_id as string));
  const withHead = new Set((heads ?? []).map((r) => r.committee_id as string));

  return (orgs ?? []).map((o) => {
    const role = (memberships.find((m) => m.organization_id === o.id)?.role ?? "Member") as UserRole;
    const all = (committees ?? []).filter((c) => c.organization_id === o.id);
    const allowed = LEADERSHIP.includes(role) ? all : all.filter((c) => myCommittees.has(c.id as string));
    return {
      id: o.id as string,
      name: o.name as string,
      slug: o.slug as string,
      role,
      committees: allowed.map((c) => ({ id: c.id as string, name: c.name as string, hasHead: withHead.has(c.id as string) })),
    };
  });
}

/** Turns an error raised by the proposal database functions into an HTTP status + message. */
export function proposalError(error: { code?: string; message: string }): { status: number; error: string } {
  switch (error.code) {
    case "42501":
      return { status: 403, error: error.message };
    case "P0002":
      return { status: 404, error: error.message };
    case "P0003":
      return { status: 409, error: error.message };
    case "22023":
    case "P0001":
      return { status: 400, error: error.message };
    case "PGRST202":
      return {
        status: 500,
        error: "The proposal workflow isn't set up yet. Run supabase/migrations/021_proposal_workflow.sql.",
      };
    default:
      return { status: 500, error: "Something went wrong. Please try again." };
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
