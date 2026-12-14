import Link from "next/link";
import PageFrame from "@/components/app_navigation/PageFrame";
import FolderCard from "@/components/folders/FolderCard";
import FolderSearch from "@/components/folders/FolderSearch";
import { displayName, loadOrgContext } from "@/lib/orgFolders";
import { canOpenCommittee, canViewMatrix, isOrgManager } from "@/lib/orgAccess";
import { canSubmitTranscript } from "@/lib/transcriptAccess";

type Params = { params: Promise<{ slug: string }> };

export const metadata = { title: "Organization folders · MimiLuxx" };

/** Level 1 of the folders: the committees of one organization. */
export default async function OrgFoldersPage({ params }: Params) {
  const { slug } = await params;
  const { org, access, committees, members, loadError } = await loadOrgContext(slug);

  const canManage = isOrgManager(access);

  return (
    <PageFrame
      active="orgs"
      eyebrow="Organization"
      title={org.name}
      subtitle="Open a committee to see its members' folders. Locked committees are ones you aren't part of."
      backHref={`/orgs/${org.slug}`}
      backLabel={`Back to ${org.name}`}
    >
      <div className="mb-6">
        <FolderSearch orgSlug={org.slug} placeholder={`Search in ${org.name}`} />
      </div>

      <div className="mb-6 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
        {canManage && (
          <Link href={`/orgs/${org.slug}/committees`} className="underline underline-offset-4 hover:text-[#E5252A]">
            Manage committees
          </Link>
        )}
        {canViewMatrix(access) && (
          <Link href={`/orgs/${org.slug}/matrix`} className="underline underline-offset-4 hover:text-[#E5252A]">
            Accountability matrix
          </Link>
        )}
        {canSubmitTranscript(access) && (
          <Link href={`/orgs/${org.slug}/transcripts`} className="underline underline-offset-4 hover:text-[#E5252A]">
            Submit a transcript
          </Link>
        )}
      </div>

      {loadError && (
        <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Could not load everything: {loadError}
        </p>
      )}

      {committees.length === 0 ? (
        <p className="rounded-2xl bg-[#F6F6F6] px-5 py-6 text-sm text-[#6b6b6b]">
          No committees yet.{canManage ? " Create the first one on the Committees tab." : " The president will add them."}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
          {committees.map((c) => {
            const inCommittee = members.filter((m) => m.committee_ids.includes(c.id));
            const count = inCommittee.length;
            const open = canOpenCommittee(access, c.id);
            const mine = access.committeeIds.includes(c.id);
            return (
              <FolderCard
                key={c.id}
                name={c.name}
                caption={`${count} member${count === 1 ? "" : "s"}${mine ? " · your committee" : ""}`}
                href={open ? `/orgs/${org.slug}/folders/${c.id}` : undefined}
                lockedReason="You can only open committees you belong to."
                highlight={mine}
                people={inCommittee.map((m) => ({ name: displayName(m), avatarUrl: m.avatar_url }))}
              />
            );
          })}
        </div>
      )}
    </PageFrame>
  );
}
