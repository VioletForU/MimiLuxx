import { getOrgHub } from "@/lib/orgHub";
import { canEditCommittee, canOpenCommittee } from "@/lib/orgAccess";
import CommitteeBoard from "@/components/org/CommitteeBoard";

type Params = { params: Promise<{ slug: string }> };

export const metadata = { title: "Committees · MimiLuxx" };

export default async function OrgCommitteesPage({ params }: Params) {
  const { slug } = await params;
  const { org, access, canManage, committees, members } = await getOrgHub(slug);

  return (
    <CommitteeBoard
      organizationId={org.id}
      orgSlug={org.slug}
      committees={committees}
      members={members}
      canManage={canManage}
      editableIds={committees.filter((c) => canEditCommittee(access, c.id)).map((c) => c.id)}
      openableIds={committees.filter((c) => canOpenCommittee(access, c.id)).map((c) => c.id)}
      myCommitteeIds={access.committeeIds}
    />
  );
}
