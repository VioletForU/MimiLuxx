import { getOrgHub } from "@/lib/orgHub";
import type { OrgInvite } from "@/lib/types/admin";
import type { OrgInviteLink } from "@/lib/types/orgHub";
import MemberDirectory from "@/components/org/MemberDirectory";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ invite?: string }>;
};

export const metadata = { title: "Members · MimiLuxx" };

export default async function OrgMembersPage({ params, searchParams }: Props) {
  const [{ slug }, { invite }] = await Promise.all([params, searchParams]);
  const { supabase, org, access, canManage, committees, members } = await getOrgHub(slug);

  // Pending invites and live links are only loaded for the people who can manage them.
  let invites: OrgInvite[] = [];
  let inviteLinks: OrgInviteLink[] = [];
  if (canManage) {
    const [invitesRes, linksRes] = await Promise.all([
      supabase
        .from("organization_invites")
        .select("id, email, role, committee_id, created_at, expires_at")
        .eq("organization_id", org.id)
        .is("accepted_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }),
      supabase
        .from("organization_invite_links")
        .select("id, token, role, committee_id, max_uses, uses, created_at, expires_at")
        .eq("organization_id", org.id)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }),
    ]);
    invites = (invitesRes.data ?? []) as OrgInvite[];
    // Hide links that have run out of uses.
    inviteLinks = ((linksRes.data ?? []) as OrgInviteLink[]).filter((l) => l.max_uses === null || l.uses < l.max_uses);
  }

  return (
    <MemberDirectory
      key={invite === "1" ? "invite" : "browse"} // remount when the header's "Invite members" is clicked on this page
      organizationId={org.id}
      members={members}
      committees={committees}
      currentUserId={access.userId}
      canManage={canManage}
      invites={invites}
      inviteLinks={inviteLinks}
      openInvite={invite === "1"}
    />
  );
}
