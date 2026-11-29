import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { routeStages } from "@/lib/stageRouting";
import { notifyProposalProgress } from "@/lib/notify/events";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }

  const { data: proposal, error: proposalError } = await supabase
    .from("proposals")
    .select("*")
    .eq("id", id)
    .single();

  if (proposalError || !proposal) {
    return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
  }

  const { data: stages, error: stagesError } = await supabase
    .from("approval_stages")
    .select("*")
    .eq("proposal_id", id)
    .order("stage_order", { ascending: true });

  if (stagesError) {
    return NextResponse.json({ error: stagesError.message }, { status: 500 });
  }

  const routedStages = routeStages(proposal, stages ?? []);

  return NextResponse.json({ proposal, stages: routedStages });
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }

  const body = await request.json();
  const { stageId, action } = body;

  if (!["approve", "reject", "request_revision"].includes(action)) {
    return NextResponse.json(
      { error: "action must be 'approve', 'reject' or 'request_revision'" },
      { status: 400 }
    );
  }

  const { data: proposal, error: proposalError } = await supabase
    .from("proposals")
    .select("*")
    .eq("id", id)
    .single();

  if (proposalError || !proposal) {
    return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
  }

  const { data: stages, error: stagesError } = await supabase
    .from("approval_stages")
    .select("*")
    .eq("proposal_id", id)
    .order("stage_order", { ascending: true });

  if (stagesError || !stages) {
    return NextResponse.json({ error: "Could not load stages" }, { status: 500 });
  }

  const routedStages = routeStages(proposal, stages);
  const targetStage = routedStages.find((s) => s.id === stageId);

  if (!targetStage) {
    return NextResponse.json({ error: "Stage not found" }, { status: 404 });
  }

  if (!targetStage.isActive) {
    return NextResponse.json(
      { error: "This stage is not currently active — earlier stages must be resolved first" },
      { status: 400 }
    );
  }

  // RBAC guard: only the user whose role matches this stage's assigned
  // signatory role can act on it — a Committee Head can't approve a
  // stage that belongs to the President, and vice versa.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || profile.role !== targetStage.approver_role) {
    return NextResponse.json(
      {
        error: `Only a ${targetStage.approver_role} can act on this stage. You are a ${profile?.role ?? "Member"}.`,
      },
      { status: 403 }
    );
  }

  const newStatus = action === "approve" ? "approved" : action === "reject" ? "rejected" : "revision_requested";

  // Rejecting and asking for a revision both need a reason the author can act on.
  const reason =
    action !== "approve" && typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  if (action !== "approve" && reason.length < 10) {
    return NextResponse.json(
      { error: "Please give a reason of at least 10 characters." },
      { status: 400 }
    );
  }

  const stageUpdate = {
    status: newStatus,
    approved_by: user.id,
    approved_at: new Date().toISOString(),
  };

  // rejection_reason comes from supabase/migrations/003_integration_tables.sql.
  // If that column has not been added yet, fall back to saving without it.
  let { error: updateStageError } = await supabase
    .from("approval_stages")
    .update(action !== "approve" ? { ...stageUpdate, rejection_reason: reason } : stageUpdate)
    .eq("id", stageId);

  if (updateStageError && action !== "approve" && /rejection_reason/.test(updateStageError.message)) {
    ({ error: updateStageError } = await supabase
      .from("approval_stages")
      .update(stageUpdate)
      .eq("id", stageId));
  }

  if (updateStageError) {
    return NextResponse.json({ error: updateStageError.message }, { status: 500 });
  }

  if (action === "reject") {
    await supabase.from("proposals").update({ status: "rejected" }).eq("id", id);
  } else if (action === "request_revision") {
    // Sent back to the author. The chain is paused until they resubmit (PUT below).
    const round = ((proposal.revision_count as number | undefined) ?? 0) + 1;
    await supabase
      .from("proposals")
      .update({ status: "revision_requested", revision_count: round, updated_at: new Date().toISOString() })
      .eq("id", id);
    // Keep what was asked for: the stage row is reset on resubmission, so it can't hold history.
    // (Written with the service role: the log has no write policy for users.)
    const { error: logError } = await createAdminClient().from("proposal_revision_log").insert({
      proposal_id: id,
      round,
      stage_order: targetStage.stage_order,
      approver_role: targetStage.approver_role,
      requested_by: user.id,
      feedback: reason,
    });
    if (logError) console.error("[proposals] could not log revision request:", logError.message);
  } else {
    const isLastStage = targetStage.stage_order === stages.length;
    await supabase
      .from("proposals")
      .update({
        status: isLastStage ? "approved" : "pending",
        current_stage: isLastStage ? targetStage.stage_order : targetStage.stage_order + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
  }

  // After the decision is saved: tell the author (final approve / reject) or the next stage's
  // approvers (approved, but more sign-offs to go). Logged, never fatal.
  await notifyProposalProgress(id, user.id);

  return NextResponse.json({ success: true });
}

/**
 * The author sends a proposal back for sign-off after an approver asked for changes.
 * The text is updated, every stage goes back to "pending", and the chain starts again from
 * the first approver, who is emailed. Only the original author can do this, and only while
 * the proposal is waiting on a revision.
 */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const title = String(body.title ?? "").trim();
  if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
  const description = typeof body.description === "string" && body.description.trim() ? body.description : null;

  const { data: proposal } = await supabase.from("proposals").select("*").eq("id", id).single();
  if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
  if (proposal.submitted_by !== user.id) {
    return NextResponse.json({ error: "Only the person who submitted this proposal can revise it." }, { status: 403 });
  }
  if (proposal.status !== "revision_requested") {
    return NextResponse.json({ error: "This proposal isn't waiting for a revision." }, { status: 409 });
  }

  // The author owns the proposal but not the stage rows, so the reset uses the service role
  // after the checks above. The status filter makes a double-click a harmless no-op.
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { data: reopened, error: reopenError } = await admin
    .from("proposals")
    .update({
      title,
      description,
      status: "pending",
      current_stage: 1,
      resubmitted_at: now,
      updated_at: now,
      decision_emailed_status: null,
    })
    .eq("id", id)
    .eq("status", "revision_requested")
    .select("id");
  if (reopenError) return NextResponse.json({ error: reopenError.message }, { status: 500 });
  if (!reopened || reopened.length === 0) {
    return NextResponse.json({ error: "This proposal was already resubmitted." }, { status: 409 });
  }

  const { error: stagesError } = await admin
    .from("approval_stages")
    .update({ status: "pending", approved_by: null, approved_at: null, rejection_reason: null, email_notified_at: null })
    .eq("proposal_id", id);
  if (stagesError) {
    console.error("[proposals] could not reset stages on resubmit:", stagesError.message);
    return NextResponse.json({ error: "Could not restart the sign-off. Please try again." }, { status: 500 });
  }

  await admin
    .from("proposal_revision_log")
    .update({ resubmitted_at: now })
    .eq("proposal_id", id)
    .eq("round", (proposal.revision_count as number | undefined) ?? 0);

  // Back to the first approver, with a "revised" subject. Logged, never fatal.
  await notifyProposalProgress(id, user.id);

  return NextResponse.json({ success: true });
}
