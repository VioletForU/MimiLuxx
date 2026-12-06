import { createClient } from "@/lib/supabase/server";
import { ORG_MANAGER_ROLES } from "@/lib/types/roles";
import { loadCommitteeStanding } from "@/lib/orgMemberships";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Who is calling a server action, inside one organization.
 * Server actions are public endpoints, so every one of them calls this first.
 * The writes then run as the signed-in person, so row-level security
 * (015_org_hub.sql) is a second, independent check.
 */
export async function getOrgActor(organizationId: string) {
  if (!UUID_RE.test(organizationId)) throw new Error("Invalid organization id");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  const [{ data: membership }, { data: profile }] = await Promise.all([
    supabase
      .from("organization_members")
      .select("id, role, committee_id")
      .eq("organization_id", organizationId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);

  const isAdmin = profile?.role === "Admin";
  const role = (membership?.role as string | undefined) ?? null;
  const standing = membership
    ? (
        await loadCommitteeStanding(supabase, user.id, [
          {
            organization_id: organizationId,
            role: membership.role as string,
            committee_id: (membership.committee_id as string | null) ?? null,
          },
        ])
      ).get(organizationId)
    : undefined;
  const headOfIds = standing?.headOfIds ?? [];
  const isManager = isAdmin || (!!role && (ORG_MANAGER_ROLES as string[]).includes(role));

  return { supabase, user, isAdmin, role, headOfIds, isManager };
}

/** President, Adviser (Coordinator) or Admin. */
export async function requireOrgManager(organizationId: string) {
  const actor = await getOrgActor(organizationId);
  if (!actor.isManager) throw new Error("Forbidden");
  return actor;
}

/** A manager, or the Committee Head of exactly this committee. */
export async function requireCommitteeEditor(organizationId: string, committeeId: string) {
  if (!UUID_RE.test(committeeId)) throw new Error("Invalid committee id");
  const actor = await getOrgActor(organizationId);
  const isHead = actor.headOfIds.includes(committeeId);
  if (!actor.isManager && !isHead) throw new Error("Forbidden");
  return actor;
}
