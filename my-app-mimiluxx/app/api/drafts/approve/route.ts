import { createClient } from "@/lib/supabase/server";
import { isSameOrigin, json, readJson } from "@/lib/apiGuards";
import { approveAndNotify } from "@/lib/draftApproval";
import { MAX_APPROVE_AT_ONCE, isUuid } from "@/lib/taskDrafts";

// Sending a handful of emails can take a few seconds.
export const maxDuration = 30;

/**
 * "Approve & Send": POST { draft_ids: string[] }.
 * Creates the tasks for the assigned members, notifies them in-app and by email, and marks
 * the drafts approved. Safe to repeat: a draft is only ever approved once.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const body = await readJson(request, 4_000);
  if (!body.ok) return json({ error: body.error }, body.status);

  const ids = (body.data as { draft_ids?: unknown } | null)?.draft_ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_APPROVE_AT_ONCE || !ids.every(isUuid)) {
    return json({ error: `draft_ids must be 1 to ${MAX_APPROVE_AT_ONCE} draft ids.` }, 400);
  }

  const result = await approveAndNotify(supabase, user.id, ids as string[]);
  return json(result.body, result.status);
}
