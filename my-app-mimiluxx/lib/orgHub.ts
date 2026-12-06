import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { AdminCommittee } from "@/lib/types/admin";
import type { OrgProfile } from "@/lib/types/orgHub";
import { isOrgManager, type OrgAccess } from "@/lib/orgAccess";
import { loadCommitteeStanding, normalizeRoster } from "@/lib/orgMemberships";

const ORG_COLUMNS = "id, name, slug, description, banner_url, logo_url, accent_color";

/**
 * Everything the organization pages share: the organization and its profile,
 * who is looking at it, its committees and its roster. Sends people away if they
 * have no business here.
 *
 * Wrapped in cache(), so the layout (header and tabs) and the page under it can
 * both call it and the database is asked once per request.
 *
 * If 015_org_hub.sql hasn't been run, the profile columns don't exist yet. The
 * loader then falls back to the plain columns and sets `setupNeeded`, so the
 * pages still open and show a hint instead of a 500.
 */
export const getOrgHub = cache(async (slug: string) => {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let setupNeeded = false;
  let orgRes = await supabase.from("organizations").select(ORG_COLUMNS).eq("slug", slug).maybeSingle();
  if (orgRes.error) {
    setupNeeded = true;
    orgRes = await supabase.from("organizations").select("id, name, slug").eq("slug", slug).maybeSingle();
  }
  const raw = orgRes.data as Partial<OrgProfile> | null;
  if (!raw || !raw.id) notFound();

  const org: OrgProfile = {
    id: raw.id,
    name: raw.name ?? "Organization",
    slug: raw.slug ?? slug,
    description: raw.description ?? null,
    banner_url: raw.banner_url ?? null,
    logo_url: raw.logo_url ?? null,
    accent_color: raw.accent_color ?? null,
  };

  const loadCommittees = async () => {
    const full = await supabase
      .from("committees")
      .select("id, organization_id, name, description, created_at")
      .eq("organization_id", org.id)
      .order("created_at", { ascending: true });
    if (!full.error) return full;
    setupNeeded = true;
    return supabase
      .from("committees")
      .select("id, organization_id, name, created_at")
      .eq("organization_id", org.id)
      .order("created_at", { ascending: true });
  };

  const [{ data: membership }, { data: profile }, committeesRes, rosterRes] = await Promise.all([
    supabase
      .from("organization_members")
      .select("id, role, committee_id")
      .eq("organization_id", org.id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    loadCommittees(),
    supabase.rpc("get_org_members", { p_org: org.id }),
  ]);

  const isAdmin = profile?.role === "Admin";
  // Only people in the organization (or an Admin) may look inside it.
  if (!membership && !isAdmin) redirect("/unauthorized");

  const standing = membership
    ? (
        await loadCommitteeStanding(supabase, user.id, [
          {
            organization_id: org.id,
            role: membership.role as string,
            committee_id: (membership.committee_id as string | null) ?? null,
          },
        ])
      ).get(org.id)
    : undefined;

  const access: OrgAccess = {
    userId: user.id,
    isAdmin,
    role: (membership?.role as string | undefined) ?? null,
    committeeIds: standing?.committeeIds ?? [],
    headOfIds: standing?.headOfIds ?? [],
  };

  return {
    supabase,
    user,
    org,
    access,
    canManage: isOrgManager(access),
    committees: (committeesRes.data ?? []) as AdminCommittee[],
    members: normalizeRoster(rosterRes.data as Parameters<typeof normalizeRoster>[0]),
    setupNeeded,
    loadError: committeesRes.error?.message ?? rosterRes.error?.message ?? null,
  };
});

export type OrgHub = Awaited<ReturnType<typeof getOrgHub>>;
