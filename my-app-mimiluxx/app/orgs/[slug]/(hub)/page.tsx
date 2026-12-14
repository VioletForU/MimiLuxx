import Link from "next/link";
import { getOrgHub } from "@/lib/orgHub";
import { canPostAnnouncements } from "@/lib/orgAccess";
import { sortAnnouncements, statusOf, committeeIdsOf, type Announcement } from "@/lib/announcements";
import type { OrgDeadline, OrgLink } from "@/lib/types/orgHub";
import { formatDate } from "@/app/admin/ui";
import { btnOutline, btnSmall, orgRoleLabel, rowCard, widget, widgetTitle, ROLE_RANK } from "@/components/org/ui";
import QuickLinks from "@/components/org/QuickLinks";
import Deadlines from "@/components/org/Deadlines";

type Params = { params: Promise<{ slug: string }> };

export const metadata = { title: "Organization · MimiLuxx" };

export default async function OrgOverviewPage({ params }: Params) {
  const { slug } = await params;
  const { supabase, org, access, canManage, committees, members } = await getOrgHub(slug);

  // Deadlines: from yesterday on, so a deadline "today" in any time zone still shows.
  const since = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const [annRes, linksRes, deadlinesRes] = await Promise.all([
    // Row-level security decides which of these this person may see (014_announcement_scopes.sql).
    supabase
      .from("announcements")
      .select("*, announcement_committees(committee_id)")
      .eq("organization_id", org.id)
      .neq("scope", "app")
      .order("created_at", { ascending: false })
      .limit(40),
    supabase.from("organization_links").select("id, label, url").eq("organization_id", org.id).order("position").order("created_at"),
    supabase
      .from("organization_deadlines")
      .select("id, title, due_date")
      .eq("organization_id", org.id)
      .gte("due_date", since)
      .order("due_date", { ascending: true })
      .limit(12),
  ]);

  const now = Date.now();
  const announcements = sortAnnouncements(
    ((annRes.data ?? []) as Announcement[]).filter((a) => statusOf(a, now) === "active")
  ).slice(0, 5);
  const committeeName = new Map(committees.map((c) => [c.id, c.name]));
  const leaders = members
    .filter((m) => ["President", "Adviser", "Vice President", "Secretary"].includes(m.role))
    .sort((a, b) => ROLE_RANK[a.role] - ROLE_RANK[b.role]);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <section className={widget} aria-labelledby="about-title">
          <h2 id="about-title" className={widgetTitle}>About</h2>
          {org.description ? (
            <p className="mt-3 max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-[#262626]">{org.description}</p>
          ) : (
            <p className="mt-3 text-sm text-[#6b6b6b]">
              {canManage ? (
                <>
                  Tell people what {org.name} is about.{" "}
                  <Link href={`/orgs/${org.slug}/settings`} className="font-bold text-[#111111] underline underline-offset-4">
                    Add a description
                  </Link>
                </>
              ) : (
                "This organization hasn't added a description yet."
              )}
            </p>
          )}
        </section>

        <section className={widget} aria-labelledby="ann-title" data-tour="org-announcements">
          <div className="flex items-center justify-between gap-3">
            <h2 id="ann-title" className={widgetTitle}>Announcements</h2>
            {canPostAnnouncements(access) && (
              <Link href="/announcements" className={`${btnOutline} ${btnSmall}`}>Post an announcement</Link>
            )}
          </div>
          {announcements.length === 0 ? (
            <p className="mt-3 text-sm text-[#6b6b6b]">Nothing pinned right now.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {announcements.map((a) => {
                const names = committeeIdsOf(a).map((id) => committeeName.get(id)).filter(Boolean);
                return (
                  <li key={a.id} className={`${rowCard} border-l-4 border-[var(--org-accent)]`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-extrabold text-[#111111]">{a.title}</h3>
                      {a.pinned && (
                        <span className="rounded-full bg-[#111111] px-2 py-0.5 text-[11px] font-bold text-white">Pinned</span>
                      )}
                      {a.priority === "critical" && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">Important</span>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm leading-relaxed text-[#404040]">{a.body}</p>
                    <p className="mt-2 text-xs text-[#6b6b6b]">
                      {a.scope === "committees" && names.length > 0 ? `For ${names.join(", ")} · ` : ""}
                      {formatDate(a.created_at)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="space-y-6">
        <Deadlines organizationId={org.id} deadlines={(deadlinesRes.data ?? []) as OrgDeadline[]} canEdit={canManage} />
        <QuickLinks organizationId={org.id} links={(linksRes.data ?? []) as OrgLink[]} canEdit={canManage} />

        <section className={widget} aria-labelledby="lead-title">
          <h2 id="lead-title" className={widgetTitle}>Leadership</h2>
          {leaders.length === 0 ? (
            <p className="mt-3 text-sm text-[#6b6b6b]">No officers yet.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {leaders.map((m) => (
                <li key={m.id} className={rowCard}>
                  <p className="font-bold text-[#111111]">{m.full_name || m.username || "Unnamed member"}</p>
                  <p className="text-xs text-[#6b6b6b]">{orgRoleLabel(m.role)}</p>
                </li>
              ))}
            </ul>
          )}
          <Link
            href={`/orgs/${org.slug}/members`}
            className="mt-4 inline-block text-sm font-bold text-[#111111] underline underline-offset-4 hover:text-[var(--org-accent-text)]"
          >
            See all members
          </Link>
        </section>
      </div>
    </div>
  );
}
