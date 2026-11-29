import Link from "next/link";
import { getOrgHub } from "@/lib/orgHub";
import { getTaskPriority } from "@/lib/priority";
import { displayName } from "@/lib/orgFolders";
import { formatDate } from "@/app/admin/ui";
import { btnAccent, btnOutline, btnSmall, rowCard, widget, widgetTitle } from "@/components/org/ui";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ show?: string }>;
};

export const metadata = { title: "Tasks · MimiLuxx" };

const BADGE: Record<string, string> = {
  Completed: "bg-green-100 text-green-700",
  Overdue: "bg-red-100 text-red-700",
  "Due Today": "bg-orange-100 text-orange-700",
  "Due Soon": "bg-yellow-100 text-yellow-800",
  Upcoming: "bg-blue-100 text-blue-700",
  "No Deadline": "bg-gray-100 text-gray-600",
};

type OrgTask = { id: string; title: string; status: string; due_date: string | null; user_id: string };

/**
 * The organization's tasks: tasks that were created FOR this organization, so every member can
 * see them. (Personal tasks stay on the Task Page and are never shown here.) The person who
 * created a task, and the organization's managers, can edit it.
 */
export default async function OrgTasksPage({ params, searchParams }: Props) {
  const [{ slug }, { show }] = await Promise.all([params, searchParams]);
  const { supabase, org, access, canManage, members } = await getOrgHub(slug);
  const mineOnly = show === "mine";

  let query = supabase
    .from("tasks")
    .select("id, title, status, due_date, user_id")
    .eq("organization_id", org.id);
  if (mineOnly) query = query.eq("user_id", access.userId);
  const { data, error } = await query;

  const owners = new Map(members.map((m) => [m.user_id, displayName(m)]));
  const tasks = ((data ?? []) as OrgTask[])
    .map((t) => ({ ...t, priority: getTaskPriority(t.due_date, t.status) }))
    .sort((a, b) => b.priority.score - a.priority.score);
  const open = tasks.filter((t) => t.priority.label !== "Completed");
  const done = tasks.filter((t) => t.priority.label === "Completed");

  const chip = (active: boolean) =>
    `rounded-full px-4 py-2 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)] ${
      active ? "bg-[#111111] text-white" : "bg-white text-neutral-600 hover:text-[#111111]"
    }`;

  const row = (t: (typeof tasks)[number]) => {
    const canEdit = t.user_id === access.userId || canManage;
    return (
      <li key={t.id} className={`${rowCard} flex flex-wrap items-center justify-between gap-3`}>
        <div className="min-w-0">
          {canEdit ? (
            <Link href={`/tasks/${t.id}/edit`} className="block truncate font-bold text-[#111111] hover:underline">
              {t.title}
            </Link>
          ) : (
            <p className="truncate font-bold text-[#111111]">{t.title}</p>
          )}
          <p className="text-xs text-[#6b6b6b]">
            {owners.get(t.user_id) ?? "A former member"}
            {t.due_date ? ` · Due ${formatDate(t.due_date)}` : " · No deadline"}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${BADGE[t.priority.label]}`}>{t.priority.label}</span>
      </li>
    );
  };

  return (
    <section className={widget} aria-labelledby="tasks-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="tasks-title" className={widgetTitle}>Tasks for {org.name}</h2>
          <p className="mt-1 max-w-prose text-sm text-[#6b6b6b]">
            Everyone in the organization can see these. When you create a task, choose whether it&apos;s for the
            organization or just for you.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/tasks" className={`${btnOutline} ${btnSmall}`}>My personal tasks</Link>
          <Link href={`/tasks/new?org=${org.slug}`} className={`${btnAccent} ${btnSmall}`}>New task for {org.name}</Link>
        </div>
      </div>

      <div className="mt-5 inline-flex gap-1 rounded-full bg-[#EAEAEA] p-1" role="group" aria-label="Which tasks to show">
        <Link href={`/orgs/${org.slug}/tasks`} className={chip(!mineOnly)} aria-current={!mineOnly ? "true" : undefined}>
          Everyone&apos;s
        </Link>
        <Link href={`/orgs/${org.slug}/tasks?show=mine`} className={chip(mineOnly)} aria-current={mineOnly ? "true" : undefined}>
          Created by me
        </Link>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {/organization_id|schema cache/.test(error.message)
            ? "Organization tasks aren't set up yet. Run supabase/migrations/016_multi_committee_task_scope.sql."
            : `Could not load tasks: ${error.message}`}
        </p>
      )}

      {open.length === 0 ? (
        <p className="mt-5 rounded-2xl bg-white px-5 py-8 text-center text-sm text-[#6b6b6b]">
          {tasks.length === 0
            ? mineOnly
              ? "You haven't created any tasks for this organization yet."
              : "No tasks for this organization yet."
            : "Everything is done. Nice work."}
        </p>
      ) : (
        <ul className="mt-5 space-y-2">{open.slice(0, 30).map(row)}</ul>
      )}

      {done.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-sm font-bold text-[#404040]">Completed ({done.length})</summary>
          <ul className="mt-3 space-y-2">{done.slice(0, 15).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
