import { createClient } from "@/lib/supabase/server";
import { json } from "@/lib/apiGuards";
import { DRAFT_COLUMNS, DRAFT_STATUSES, isUuid } from "@/lib/taskDrafts";

export async function GET(request: Request) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const params = new URL(request.url).searchParams;
  const org = params.get("organization_id");
  const batch = params.get("batch_id");
  const status = params.get("status");

  if (!isUuid(org)) return json({ error: "organization_id is required" }, 400);
  if (batch !== null && !isUuid(batch)) return json({ error: "Invalid batch_id" }, 400);
  if (status !== null && !(DRAFT_STATUSES as readonly string[]).includes(status)) {
    return json({ error: "Invalid status" }, 400);
  }

  let query = supabase
    .from("task_drafts")
    .select(DRAFT_COLUMNS)
    .eq("organization_id", org)
    .eq("submitted_by", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (batch) query = query.eq("batch_id", batch);
  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) {
    console.error("drafts list failed", error.code);
    return json({ error: "Could not load drafts." }, 500);
  }

  return json({ drafts: data });
}