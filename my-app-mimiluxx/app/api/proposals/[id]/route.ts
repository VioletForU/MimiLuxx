import { createClient } from "@/lib/supabase/server";
import { routeStages } from "@/lib/stageRouting";
import { isSameOrigin, json, readJson } from "@/lib/apiGuards";
import { proposalError, UUID_RE } from "@/lib/proposals";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return json({ error: "Proposal not found" }, 404);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const { data: proposal } = await supabase.from("proposals").select("*").eq("id", id).maybeSingle();
  if (!proposal) return json({ error: "Proposal not found" }, 404);

  const [{ data: stages, error: stagesError }, { data: events }] = await Promise.all([
    supabase.from("approval_stages").select("*").eq("proposal_id", id).order("stage_order"),
    supabase.from("proposal_events").select("*").eq("proposal_id", id).order("created_at"),
  ]);
  if (stagesError) return json({ error: stagesError.message }, 500);

  const routed = routeStages(proposal, stages ?? []);
  const active = routed.find((s) => s.isActive);
  // 'holder', 'backup' or null: decided by the database, the same check approvals use.
  const { data: actorKind } = active
    ? await supabase.rpc("stage_actor_kind", { p_stage: active.id })
    : { data: null };

  return json({ proposal, stages: routed, events: events ?? [], actorKind: actorKind ?? null });
}

/**
 * { action: "approve" | "reject", stageId, reason? }  decide the active stage
 * { action: "resubmit", title, description }          send a rejected proposal back to stage 1
 * Each is one database function, so the stage and the proposal always change together.
 */
export async function PATCH(request: Request, { params }: Params) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const { id } = await params;
  if (!UUID_RE.test(id)) return json({ error: "Proposal not found" }, 404);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const body = await readJson(request, 20_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const data = (body.data ?? {}) as Record<string, unknown>;
  const action = data.action;

  if (action === "resubmit") {
    const { error } = await supabase.rpc("resubmit_proposal", {
      p_id: id,
      p_title: String(data.title ?? ""),
      p_description: String(data.description ?? ""),
    });
    if (error) {
      const e = proposalError(error);
      return json({ error: e.error }, e.status);
    }
    return json({ success: true });
  }

  if (action !== "approve" && action !== "reject") {
    return json({ error: "action must be 'approve', 'reject' or 'resubmit'" }, 400);
  }
  const stageId = String(data.stageId ?? "");
  if (!UUID_RE.test(stageId)) return json({ error: "Stage not found" }, 404);

  // Make sure the stage belongs to THIS proposal (the URL), not just any proposal.
  const { data: stage } = await supabase
    .from("approval_stages")
    .select("id")
    .eq("id", stageId)
    .eq("proposal_id", id)
    .maybeSingle();
  if (!stage) return json({ error: "Stage not found" }, 404);

  const { error } = await supabase.rpc("decide_proposal_stage", {
    p_stage: stageId,
    p_action: action,
    p_reason: typeof data.reason === "string" ? data.reason : null,
  });
  if (error) {
    const e = proposalError(error);
    return json({ error: e.error }, e.status);
  }
  return json({ success: true });
}
