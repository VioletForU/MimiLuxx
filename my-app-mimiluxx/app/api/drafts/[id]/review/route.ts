import { createClient } from "@/lib/supabase/server";
import { isSameOrigin, json, readJson } from "@/lib/apiGuards";
import { isUuid } from "@/lib/taskDrafts";
import { approveAndNotify } from "@/lib/draftApproval";

export const maxDuration = 30;

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Invalid id" }, 400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const body = await readJson(request, 1_000);
  if (!body.ok) return json({ error: body.error }, body.status);

  const action = (body.data as { action?: unknown } | null)?.action;
  if (action !== "approved" && action !== "rejected") {
    return json({ error: "action must be approved or rejected" }, 400);
  }

  // Approving creates the task and notifies the assignee, so it has its own path.
  if (action === "approved") {
    const result = await approveAndNotify(supabase, user.id, [id]);
    return json(result.body, result.status);
  }

  const { error } = await supabase.rpc("review_task_draft", {
    p_id: id,
    p_status: "rejected",
  });
  if (error) {
    if (error.code === "P0002") return json({ error: "Draft not found or already reviewed." }, 404);
    return json({ error: "Could not update the draft." }, 500);
  }
  return json({ ok: true });
}