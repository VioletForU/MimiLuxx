import { createClient } from "@/lib/supabase/server";
import { isSameOrigin, json, readJson } from "@/lib/apiGuards";
import {
  DRAFT_COLUMNS,
  PENDING_REVIEW,
  isUuid,
  validateDraftPatch,
} from "@/lib/taskDrafts";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Invalid id" }, 400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const body = await readJson(request, 8_000);
  if (!body.ok) return json({ error: body.error }, body.status);

  const checked = validateDraftPatch(body.data);
  if (!checked.ok) return json({ error: checked.error }, 400);

  const { data, error } = await supabase
    .from("task_drafts")
    .update(checked.patch)
    .eq("id", id)
    .eq("submitted_by", user.id)
    .eq("status", PENDING_REVIEW)
    .select(DRAFT_COLUMNS)
    .maybeSingle();

  if (error) {
    if (error.code === "23514") {
      return json({ error: "That committee or member is not part of this organization." }, 422);
    }
    console.error("draft update failed", error.code);
    return json({ error: "Could not update the draft." }, 500);
  }
  if (!data) return json({ error: "Draft not found" }, 404);

  return json({ draft: data });
}

export async function DELETE(request: Request, { params }: Params) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Invalid id" }, 400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const { data, error } = await supabase
    .from("task_drafts")
    .delete()
    .eq("id", id)
    .eq("submitted_by", user.id)
    .eq("status", PENDING_REVIEW)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("draft delete failed", error.code);
    return json({ error: "Could not delete the draft." }, 500);
  }
  if (!data) return json({ error: "Draft not found" }, 404);

  return json({ success: true });
}