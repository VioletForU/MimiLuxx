import type { createClient } from "@/lib/supabase/server";
import type { OrgMember } from "@/lib/types/admin";

type Supabase = Awaited<ReturnType<typeof createClient>>;

type RawMember = Omit<OrgMember, "committee_ids" | "head_of"> & {
  committee_ids?: string[] | null;
  head_of?: string[] | null;
};

/**
 * Roster rows from get_org_members, always with committee_ids / head_of filled in.
 * Before 016_multi_committee_task_scope.sql is run those columns don't exist, so they're
 * rebuilt from the single committee the older function returns.
 */
export function normalizeRoster(rows: RawMember[] | null | undefined): OrgMember[] {
  return (rows ?? []).map((m) => ({
    ...m,
    committee_ids: m.committee_ids ?? (m.committee_id ? [m.committee_id] : []),
    head_of: m.head_of ?? (m.role === "Committee Head" && m.committee_id ? [m.committee_id] : []),
  }));
}

export type CommitteeStanding = { committeeIds: string[]; headOfIds: string[] };

/**
 * For one person: which committees they belong to and which they lead, per organization.
 * One query covers every organization. Falls back to the single committee on the
 * membership row if the committee_memberships table doesn't exist yet.
 */
export async function loadCommitteeStanding(
  supabase: Supabase,
  userId: string,
  memberships: { organization_id: string; role: string; committee_id: string | null }[]
): Promise<Map<string, CommitteeStanding>> {
  const byOrg = new Map<string, CommitteeStanding>();
  for (const m of memberships) byOrg.set(m.organization_id, { committeeIds: [], headOfIds: [] });

  const { data, error } = await supabase
    .from("committee_memberships")
    .select("organization_id, committee_id, is_head")
    .eq("user_id", userId);

  if (error) {
    for (const m of memberships) {
      if (!m.committee_id) continue;
      const s = byOrg.get(m.organization_id)!;
      s.committeeIds.push(m.committee_id);
      if (m.role === "Committee Head") s.headOfIds.push(m.committee_id);
    }
    return byOrg;
  }

  for (const row of (data ?? []) as { organization_id: string; committee_id: string; is_head: boolean }[]) {
    const s = byOrg.get(row.organization_id) ?? { committeeIds: [], headOfIds: [] };
    s.committeeIds.push(row.committee_id);
    if (row.is_head) s.headOfIds.push(row.committee_id);
    byOrg.set(row.organization_id, s);
  }
  return byOrg;
}
