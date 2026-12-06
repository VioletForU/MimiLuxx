import { notFound, redirect } from "next/navigation";
import PageFrame from "@/components/app_navigation/PageFrame";
import { displayName, loadOrgContext } from "@/lib/orgFolders";
import { canOpenCommittee, isCommitteeLead } from "@/lib/orgAccess";
import ReviewBoard, { type BoardFile, type BoardMember, type BoardReview } from "./ReviewBoard";

type Params = { params: Promise<{ slug: string; committeeId: string }> };

export const metadata = { title: "Review submissions · MimiLuxx" };

/**
 * Level 2½: every member's files in one committee, with a side-panel previewer so a lead
 * can step through submissions without opening folders one at a time.
 * Only committee leads (and organization leadership) can be here; the database enforces the
 * same rule on the files themselves (010_member_files.sql) and on decisions (016_file_reviews.sql).
 */
export default async function ReviewSubmissionsPage({ params }: Params) {
  const { slug, committeeId } = await params;
  const { supabase, org, access, committees, members } = await loadOrgContext(slug);

  const committee = committees.find((c) => c.id === committeeId);
  if (!committee) notFound();
  if (!canOpenCommittee(access, committee.id)) redirect(`/orgs/${org.slug}/folders`);
  if (!isCommitteeLead(access, committee.id)) redirect(`/orgs/${org.slug}/folders/${committee.id}`);

  // Same order as the committee page: you first, then committee heads, then everyone by name.
  const roster = members
    .filter((m) => m.committee_ids.includes(committee.id))
    .sort((a, b) => {
      const rank = (m: (typeof members)[number]) => (m.user_id === access.userId ? 0 : m.head_of.includes(committee.id) ? 1 : 2);
      return rank(a) - rank(b) || displayName(a).localeCompare(displayName(b));
    });
  const ownerIds = roster.map((m) => m.user_id);

  const [filesRes, reviewsRes, profilesRes] = ownerIds.length
    ? await Promise.all([
        supabase
          .from("member_files")
          .select("id, owner_id, path, file_name, mime_type, size_bytes, created_at")
          .eq("organization_id", org.id)
          .in("owner_id", ownerIds)
          .order("created_at", { ascending: true })
          .limit(2000),
        // Filtered by person rather than by file id: a long list of ids would overflow the request URL.
        supabase
          .from("member_file_reviews")
          .select("file_id, status, feedback, reviewed_by, reviewed_at")
          .eq("organization_id", org.id)
          .in("owner_id", ownerIds),
        supabase.from("profiles").select("id, avatar_url").in("id", ownerIds),
      ])
    : [null, null, null];

  const files: BoardFile[] = (filesRes?.data ?? []).map((f) => ({
    id: f.id as string,
    ownerId: f.owner_id as string,
    path: f.path as string,
    name: f.file_name as string,
    mimeType: (f.mime_type as string | null) ?? null,
    sizeBytes: Number(f.size_bytes),
    createdAt: f.created_at as string,
  }));

  const reviews: BoardReview[] = (reviewsRes?.data ?? []).map((r) => ({
    fileId: r.file_id as string,
    status: r.status as BoardReview["status"],
    feedback: (r.feedback as string | null) ?? null,
    reviewedBy: (r.reviewed_by as string | null) ?? null,
    reviewedAt: r.reviewed_at as string,
  }));

  const avatars = new Map((profilesRes?.data ?? []).map((p) => [p.id as string, (p.avatar_url as string | null) ?? null]));

  const board: BoardMember[] = roster.map((m) => ({
    userId: m.user_id,
    name: m.user_id === access.userId ? `${displayName(m)} (you)` : displayName(m),
    role: m.head_of.includes(committee.id) ? "Committee Head" : m.role === "Committee Head" ? "Member" : m.role,
    avatarUrl: avatars.get(m.user_id) ?? null,
    // Leads review everyone's work except their own.
    canReview: m.user_id !== access.userId,
  }));

  const names: Record<string, string> = {};
  for (const m of members) names[m.user_id] = displayName(m);

  return (
    <PageFrame
      active="orgs"
      eyebrow={`${org.name} · ${committee.name}`}
      title="Review submissions"
      subtitle="Preview each member's files without leaving the page. Use ← / → to move between members, and approve or ask for a revision right from the preview."
      backHref={`/orgs/${org.slug}/folders/${committee.id}`}
      backLabel={`Back to ${committee.name}`}
    >
      {filesRes?.error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Could not load the files: {filesRes.error.message}
        </p>
      )}
      <ReviewBoard
        organizationId={org.id}
        members={board}
        files={files}
        reviews={reviews}
        reviewsError={reviewsRes?.error?.message ?? null}
        names={names}
      />
    </PageFrame>
  );
}
