import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgHub } from "@/lib/orgHub";
import { displayName } from "@/lib/orgFolders";
import { widget, widgetTitle } from "@/components/org/ui";
import DraftGenerator from "@/components/DraftGenerator";

type Params = { params: Promise<{ slug: string }> };

export const metadata = { title: "Transcript · MimiLuxx" };

/**
 * Turn meeting minutes into task drafts. Only the President, Advisers and Admins use this, so it
 * lives here in the organization hub instead of on every member's Tasks page. Approved drafts
 * become real tasks of this organization (see the Tasks tab).
 */
export default async function OrgTranscriptPage({ params }: Params) {
  const { slug } = await params;
  const { org, canManage, committees, members } = await getOrgHub(slug);
  if (!canManage) redirect(`/orgs/${org.slug}`);

  const committeeNames = Object.fromEntries(committees.map((c) => [c.id, c.name]));
  const memberNames = Object.fromEntries(members.map((m) => [m.user_id, displayName(m)]));

  return (
    <section className={widget} aria-labelledby="transcript-title">
      <h2 id="transcript-title" className={widgetTitle}>Transcript to tasks</h2>
      <p className="mt-1 max-w-prose text-sm text-[#6b6b6b]">
        Paste your meeting transcript and review the suggested tasks. Approved ones are added to{" "}
        <Link href={`/orgs/${org.slug}/tasks`} className="font-bold text-[#111] underline">
          {org.name}&apos;s tasks
        </Link>
        .
      </p>
      <div className="mt-5">
        <DraftGenerator organizationId={org.id} committeeNames={committeeNames} memberNames={memberNames} />
      </div>
    </section>
  );
}
