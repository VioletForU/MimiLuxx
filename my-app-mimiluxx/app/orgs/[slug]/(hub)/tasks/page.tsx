import Link from "next/link";
import { getOrgHub } from "@/lib/orgHub";
import { getTaskPriority } from "@/lib/priority";
import { formatDate } from "@/app/admin/ui";
import { btnAccent, btnOutline, rowCard, widget, widgetTitle } from "@/components/org/ui";

type Params = { params: Promise<{ slug: string }> };

export const metadata = { title: "Tasks · MimiLuxx" };

const BADGE: Record<string, string> = {
  Completed: "bg-green-100 text-green-700",
  Overdue: "bg-red-100 text-red-700",
  "Due Today": "bg-orange-100 text-orange-700",
  "Due Soon": "bg-yellow-100 text-yellow-800",
  Upcoming: "bg-blue-100 text-blue-700",
  "No Deadline": "bg-gray-100 text-gray-600",
};

/**
 * The Tasks tab. Tasks live on the full Task Page; this is a quick view of the
 * signed-in person's own tasks. Tasks aren't tied to an organization in the database
 * (tasks.user_id only), so this list is the same in every organization.
 */
export default async function OrgTasksPage({ params }: Params) {
  const { slug } = await params;
  const { supabase, org, access } = await getOrgHub(slug);

  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, status, due_date")
    .eq("user_id", access.userId);

  const tasks = (data ?? [])
    .map((t) => ({ ...t, priority: getTaskPriority(t.due_date as string | null, t.status as string | null) }))
    .sort((a, b) => b.priority.score - a.priority.score);
  const open = tasks.filter((t) => t.priority.label !== "Completed");

  return (
    <section className={widget} aria-labelledby="tasks-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="tasks-title" className={widgetTitle}>Your tasks</h2>
          <p className="mt-1 text-sm text-[#6b6b6b]">
            Most urgent first. Tasks aren&apos;t tied to {org.name} yet, so this is your full list.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/tasks" className={btnOutline}>Open task board</Link>
          <Link href="/tasks/new" className={btnAccent}>New task</Link>
        </div>
      </div>

      {error && <p role="alert" className="mt-4 text-sm text-red-700">Could not load tasks: {error.message}</p>}

      {open.length === 0 ? (
        <p className="mt-5 rounded-2xl bg-white px-5 py-8 text-center text-sm text-[#6b6b6b]">
          {tasks.length === 0 ? "No tasks yet." : "Everything is done. Nice work."}
        </p>
      ) : (
        <ul className="mt-5 space-y-2">
          {open.slice(0, 12).map((t) => (
            <li key={t.id} className={`${rowCard} flex flex-wrap items-center justify-between gap-3`}>
              <div className="min-w-0">
                <Link href={`/tasks/${t.id}/edit`} className="block truncate font-bold text-[#111111] hover:underline">
                  {t.title as string}
                </Link>
                <p className="text-xs text-[#6b6b6b]">{t.due_date ? `Due ${formatDate(t.due_date as string)}` : "No deadline"}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${BADGE[t.priority.label]}`}>{t.priority.label}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
