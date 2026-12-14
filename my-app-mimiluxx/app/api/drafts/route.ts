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

  const drafts = (data ?? []) as unknown as { id: string; suggested_assignee_id: string | null }[];

  // Everyone on a draft: the primary assignee first, then the extras (025_draft_multi_assignees.sql).
  // If that migration isn't applied yet the list simply holds the primary assignee.
  const extras = new Map<string, string[]>();
  if (drafts.length > 0) {
    const { data: rows, error: extraError } = await supabase
      .from("task_draft_assignees")
      .select("draft_id, user_id")
      .in("draft_id", drafts.map((d) => d.id))
      .order("position", { ascending: true });
    if (!extraError) {
      for (const r of (rows ?? []) as { draft_id: string; user_id: string }[]) {
        extras.set(r.draft_id, [...(extras.get(r.draft_id) ?? []), r.user_id]);
      }
    }
  }

  return json({
    drafts: drafts.map((d) => ({
      ...d,
      assignee_ids: [
        ...(d.suggested_assignee_id ? [d.suggested_assignee_id] : []),
        ...(extras.get(d.id) ?? []).filter((id) => id !== d.suggested_assignee_id),
      ],
    })),
  });
}