import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { isSameOrigin, json, readJson } from "@/lib/apiGuards";
import { DRAFT_COLUMNS, cleanLine, cleanText, isUuid } from "@/lib/taskDrafts";
import { canSubmitTranscript } from "@/lib/transcriptAccess";
import { ExtractionError, extractDrafts, getModel } from "@/lib/ai/extractDrafts";

export const maxDuration = 60;

const MIN_TRANSCRIPT = 20;
const MAX_TRANSCRIPT = 20_000;
const MAX_RUNS_PER_HOUR = 10;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const body = await readJson(request, 60_000);
  if (!body.ok) return json({ error: body.error }, body.status);

  const input = body.data as { organization_id?: unknown; transcript?: unknown } | null;
  if (!input || !isUuid(input.organization_id)) {
    return json({ error: "organization_id is required" }, 400);
  }
  if (typeof input.transcript !== "string") {
    return json({ error: "transcript is required" }, 400);
  }
  if (input.transcript.length > MAX_TRANSCRIPT) {
    return json({ error: `Transcript is limited to ${MAX_TRANSCRIPT} characters.` }, 413);
  }

  const orgId = input.organization_id;
  const transcript = cleanText(input.transcript, MAX_TRANSCRIPT);
  if (transcript.length < MIN_TRANSCRIPT) {
    return json({ error: "Transcript is too short." }, 400);
  }

  // Only people inside the organization (or an Admin). Same answer either way, so
  // nobody can probe which organizations exist.
  const [{ data: isMember }, { data: isAdmin }] = await Promise.all([
    supabase.rpc("is_org_member", { p_org: orgId }),
    supabase.rpc("is_app_admin"),
  ]);
  if (!isMember && !isAdmin) return json({ error: "Organization not found" }, 404);

  // Same rule as /api/transcripts: only the President and Committee Heads (or an Admin).
  const { data: membership } = await supabase
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!canSubmitTranscript({ isAdmin: !!isAdmin, role: (membership?.role as string | undefined) ?? null })) {
    return json({ error: "Only committee heads and the president can submit transcripts." }, 403);
  }

  // Cost control: a per-person hourly limit (every processed transcript is a batch).
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await supabase
    .from("task_draft_batches")
    .select("id", { count: "exact", head: true })
    .eq("submitted_by", user.id)
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_RUNS_PER_HOUR) {
    return json({ error: "Too many requests. Try again later." }, 429, { "Retry-After": "3600" });
  }

  // The same transcript is never sent to the AI twice.
  const hash = createHash("sha256").update(`${orgId}\n${transcript}`).digest("hex");
  const { data: existing } = await supabase
    .from("task_draft_batches")
    .select("id")
    .eq("submitted_by", user.id)
    .eq("organization_id", orgId)
    .eq("transcript_hash", hash)
    .maybeSingle();
  if (existing) {
    return json({ error: "You already submitted this transcript.", batch_id: existing.id }, 409);
  }

  // The only committees and members the AI is allowed to pick from.
  const [committeesRes, membersRes] = await Promise.all([
    supabase.from("committees").select("id, name").eq("organization_id", orgId),
    supabase.rpc("get_org_members", { p_org: orgId }),
  ]);
  if (committeesRes.error || membersRes.error) {
    return json({ error: "Could not load the organization." }, 500);
  }

  const committees = (committeesRes.data ?? []).map((c) => ({
    id: String(c.id),
    name: cleanLine(c.name, 80),
  }));
  const people = (
    (membersRes.data ?? []) as {
      user_id: string;
      full_name: string | null;
      committee_id: string | null;
    }[]
  ).map((m) => ({
    user_id: m.user_id,
    full_name: cleanLine(m.full_name ?? "Member", 80),
    committee_id: m.committee_id,
  }));

  let items;
  try {
    items = await extractDrafts({ transcript, committees, people });
  } catch (err) {
    if (err instanceof ExtractionError) {
      return json({ error: err.publicMessage }, err.code === "not_configured" ? 503 : 502);
    }
    console.error("draft generation failed");
    return json({ error: "Could not generate drafts." }, 500);
  }

  const { data: batchId, error: saveError } = await supabase.rpc("create_task_draft_batch", {
    p_org: orgId,
    p_hash: hash,
    p_chars: transcript.length,
    p_model: getModel(),
    p_items: items,
  });

  if (saveError) {
    if (saveError.code === "23505") {
      return json({ error: "You already submitted this transcript." }, 409);
    }
    console.error("draft save failed", saveError.code);
    return json({ error: "Could not save the drafts." }, 500);
  }

  const { data: drafts } = await supabase
    .from("task_drafts")
    .select(DRAFT_COLUMNS)
    .eq("batch_id", batchId)
    .order("created_at", { ascending: true });

  return json(
    {
      batch_id: batchId,
      count: drafts?.length ?? 0,
      drafts: drafts ?? [],
      message: items.length === 0 ? "No actionable tasks were found in that transcript." : undefined,
    },
    201
  );
}