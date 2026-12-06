import { createClient } from "@/lib/supabase/server";
import { isSameOrigin, json, readJson } from "@/lib/apiGuards";
import { isUuid, validateAssigneeIds } from "@/lib/taskDrafts";

type Params = { params: Promise<{ id: string }> };

/**
 * PUT { assignee_ids: string[] }: replaces everyone a draft is assigned to.
 * The first id is the primary assignee, the others get their own copy of the task when the
 * draft is approved. An empty list clears the assignees.
 */
export async function PUT(request: Request, { params }: Params) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Invalid id" }, 400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const body = await readJson(request, 4_000);
  if (!body.ok) return json({ error: body.error }, body.status);

  const checked = validateAssigneeIds((body.data as { assignee_ids?: unknown } | null)?.assignee_ids);
  if (!checked.ok) return json({ error: checked.error }, 400);

  const { data, error } = await supabase.rpc("set_draft_assignees", {
    p_draft: id,
    p_user_ids: checked.ids,
  });

  if (error) {
    if (error.code === "P0002") return json({ error: "Draft not found or already reviewed." }, 404);
    if (error.code === "23514") {
      return json({ error: "Everyone you pick must be a member of this organization." }, 422);
    }
    if (error.code === "22023") return json({ error: "Too many assignees." }, 400);
    if (error.code === "PGRST202" || /set_draft_assignees/.test(error.message ?? "")) {
      return json(
        { error: "Assigning several people isn't set up yet. Run supabase/migrations/025_draft_multi_assignees.sql." },
        500
      );
    }
    console.error("set draft assignees failed", error.code);
    return json({ error: "Could not update the assignees." }, 500);
  }

  return json({ assignee_ids: (data as string[] | null) ?? checked.ids });
}
