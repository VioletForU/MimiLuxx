import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getApprovalChain } from "@/lib/types/roles";
import { notifyProposalProgress } from "@/lib/notify/events";

export async function POST(request: Request) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }

  const body = await request.json();
  const title = String(body.title ?? "").trim();

  if (!title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }

  // The approval chain depends on who is submitting (e.g. a Committee Head's
  // proposal skips the Committee Head stage and goes straight to the President).
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  const chain = getApprovalChain(profile?.role);

  const { data: proposal, error: proposalError } = await supabase
    .from("proposals")
    .insert({
      title,
      description: body.description || null,
      submitted_by: user.id,
    })
    .select()
    .single();

  if (proposalError || !proposal) {
    return NextResponse.json(
      { error: proposalError?.message || "Could not create proposal" },
      { status: 500 }
    );
  }

  // Auto-generate the approval chain (see getApprovalChain in lib/types/roles.ts).
  const { error: stagesError } = await supabase.from("approval_stages").insert(
    chain.map((stage) => ({ proposal_id: proposal.id, ...stage }))
  );

  if (stagesError) {
    return NextResponse.json({ error: stagesError.message }, { status: 500 });
  }

  // Tell the first stage's approvers it is waiting for them. Logged, never fatal.
  await notifyProposalProgress(proposal.id as string, user.id);

  return NextResponse.json({ proposal });
}

export async function GET() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("proposals")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ proposals: data });
}
