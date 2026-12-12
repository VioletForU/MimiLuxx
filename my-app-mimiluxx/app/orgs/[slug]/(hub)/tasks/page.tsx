import Link from "next/link";
import { getOrgHub } from "@/lib/orgHub";
import { getTaskPriority } from "@/lib/priority";
import { displayName } from "@/lib/orgFolders";
import { formatDate } from "@/app/admin/ui";
import { btnAccent, btnOutline, btnSmall, widget, widgetTitle } from "@/components/org/ui";
import type { Person } from "@/components/Avatar";
import OrgTaskList, { type OrgTaskRow } from "./OrgTaskList";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ show?: string; created?: string; failed?: string }>;
};

export const metadata = { title: "Tasks · MimiLuxx" };

type OrgTask = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  due_date: string | null;
  created_at: string;
  user_id: string;
};

/**
 * The organization's tasks: tasks that were created FOR this organization, so every member can
 * see them. (Personal tasks stay on the Task Page and are never shown here.) The person who
 * created a task, and the organization's managers, can edit it.
 */
export default async function OrgTasksPage({ params, searchParams }: Props) {
  const [{ slug }, { show, created, failed }] = await Promise.all([params, searchParams]);
  const failedUploads = Number(failed) || 0;
  const { supabase, org, access, canManage, members } = await getOrgHub(slug);
  const mineOnly = show === "mine";

  let query = supabase
    .from("tasks")
    .select("id, title, description, status, due_date, created_at, user_id")
    .eq("organization_id", org.id);
  if (mineOnly) query = query.eq("user_id", access.userId);
  const { data, error } = await query;

  // Who each task is assigned to. Empty (not an error) until migration 024 has been run.
  const assigneesByTask = new Map<string, string[]>();
  const taskIds = ((data ?? []) as { id: string }[]).map((t) => t.id);
  if (taskIds.length > 0) {
    const { data: links } = await supabase.from("task_assignees").select("task_id, user_id").in("task_id", taskIds);
    for (const l of (links ?? []) as { task_id: string; user_id: string }[]) {
      assigneesByTask.set(l.task_id, [...(assigneesByTask.get(l.task_id) ?? []), l.user_id]);
    }
  }

  const people = new Map<string, Person>(members.map((m) => [m.user_id, { name: displayName(m), avatarUrl: m.avatar_url ?? null }]));
  const FORMER: Person = { name: "A former member" };
  const tasks = ((data ?? []) as OrgTask[])
    .map((t) => ({ ...t, priority: getTaskPriority(t.due_date, t.status) }))
    .sort((a, b) => b.priority.score - a.priority.score);
  const open = tasks.filter((t) => t.priority.label !== "Completed");
  const done = tasks.filter((t) => t.priority.label === "Completed");

  const chip = (active: boolean) =>
    `rounded-full px-4 py-2 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)] ${
      active ? "bg-[#111111] text-white" : "bg-white text-neutral-600 hover:text-[#111111]"
    }`;

  const toRow = (t: (typeof tasks)[number]): OrgTaskRow => {
    const mine = t.user_id === access.userId;
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      status: t.status,
      due_date: t.due_date,
      dueText: t.due_date ? formatDate(t.due_date) : null,
      createdText: formatDate(t.created_at),
      owner: people.get(t.user_id) ?? FORMER,
      assignees: (assigneesByTask.get(t.id) ?? []).map((id) => people.get(id) ?? FORMER).sort((a, b) => a.name.localeCompare(b.name)),
      priorityLabel: t.priority.label,
      mine,
      canEdit: mine || canManage,
      // Your own tasks open in the task panel on My tasks (status, files, comments in one place);
      // managers open other people's tasks in the edit form.
      href: mine ? `/tasks?open=${t.id}` : `/tasks/${t.id}/edit`,
    };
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

      {created && (
        <div role="status" className="mt-5 rounded-2xl border-l-8 border-[#2f9e44] bg-white px-4 py-3">
          <p className="text-sm font-extrabold text-[#111]">Task created</p>
          <p className="text-xs text-[#555]">
            {failedUploads > 0 ? (
              <>
                {failedUploads === 1 ? "1 file" : `${failedUploads} files`} did not upload.{" "}
                <Link href={`/tasks?open=${created}`} className="font-bold text-[#E5252A] no-underline hover:underline">
                  Open the task to add {failedUploads === 1 ? "it" : "them"} →
                </Link>
              </>
            ) : (
              "It's highlighted below."
            )}
          </p>
        </div>
      )}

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
        <div className="mt-5">
          <OrgTaskList tasks={open.slice(0, 30).map(toRow)} createdId={created} />
        </div>
      )}

      {done.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-sm font-bold text-[#404040]">Completed ({done.length})</summary>
          <div className="mt-3">
            <OrgTaskList tasks={done.slice(0, 15).map(toRow)} createdId={created} />
          </div>
        </details>
      )}
    </section>
  );
}
