import PageFrame from "@/components/app_navigation/PageFrame";
import EditTaskForm from "./EditTaskForm";
import { requireUser } from "@/lib/supabase/requireUser";
import { createClient } from "@/lib/supabase/server";
import { listAssignees, listMyOrganizations } from "@/lib/taskAccess";

export const metadata = { title: "Edit Task · MimiLuxx" };

export default async function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/tasks/${id}/edit`);
  const supabase = await createClient();
  const organizations = await listMyOrganizations(supabase, user.id);
  const assignees = await listAssignees(supabase, organizations.map((o) => o.id));

  return (
    <PageFrame
      active="tasks"
      eyebrow="Tasks"
      title="Edit task"
      subtitle="Update the details, status, deadline or who it's for. Your dashboard re-ranks tasks by due date automatically."
      backHref="/tasks"
      backLabel="Back to tasks"
    >
      <EditTaskForm organizations={organizations} assigneesByOrg={assignees} />
    </PageFrame>
  );
}
