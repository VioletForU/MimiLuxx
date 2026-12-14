import PageFrame from "@/components/app_navigation/PageFrame";
import NewTaskForm from "./NewTaskForm";
import { requireUser } from "@/lib/supabase/requireUser";
import { createClient } from "@/lib/supabase/server";
import { listAssignees, listMyOrganizations } from "@/lib/taskAccess";

export const metadata = { title: "New Task · MimiLuxx" };

type Props = { searchParams: Promise<{ org?: string }> };

export default async function NewTaskPage({ searchParams }: Props) {
  const { org: orgSlug } = await searchParams;
  const user = await requireUser("/tasks/new");

  // The organizations this person can file a task under. "?org=<slug>" (from an organization's
  // Tasks tab) pre-selects one.
  const supabase = await createClient();
  const organizations = await listMyOrganizations(supabase, user.id);
  const assignees = await listAssignees(supabase, organizations.map((o) => o.id));
  const preselected = orgSlug ? organizations.find((o) => o.slug === orgSlug) ?? null : null;

  return (
    <PageFrame
      active="tasks"
      eyebrow="Tasks"
      title="Create a task"
      subtitle="Add what needs doing and when it is due, and choose whether it's just for you or for an organization. Your dashboard ranks tasks by deadline automatically."
      backHref={preselected ? `/orgs/${preselected.slug}/tasks` : undefined}
      backLabel={preselected ? `Back to ${preselected.name}` : undefined}
    >
      <NewTaskForm
        organizations={organizations.map((o) => ({ id: o.id, name: o.name }))}
        assignees={assignees}
        defaultOrganizationId={preselected?.id ?? ""}
        returnTo={preselected ? `/orgs/${preselected.slug}/tasks` : "/tasks"}
      />
    </PageFrame>
  );
}
