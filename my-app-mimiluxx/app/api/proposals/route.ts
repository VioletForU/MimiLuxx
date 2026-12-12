import { createClient } from "@/lib/supabase/server";
import { isSameOrigin, json, readJson } from "@/lib/apiGuards";
import { proposalError, UUID_RE } from "@/lib/proposals";

// Creating a proposal is ONE database call (submit_proposal in 021_proposal_workflow.sql):
// it checks the organization and committee, builds the approval chain from the person's
// role in that organization, and saves everything together, or nothing at all.
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const body = await readJson(request, 20_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const data = (body.data ?? {}) as Record<string, unknown>;

  const title = String(data.title ?? "").trim();
  const description = String(data.description ?? "");
  const organizationId = String(data.organization_id ?? "");
  const committeeId = data.committee_id ? String(data.committee_id) : null;

  if (!title) return json({ error: "Title is required" }, 400);
  if (!UUID_RE.test(organizationId)) return json({ error: "Choose an organization." }, 400);
  if (committeeId && !UUID_RE.test(committeeId)) return json({ error: "Choose a valid committee." }, 400);

  const { data: id, error } = await supabase.rpc("submit_proposal", {
    p_org: organizationId,
    p_committee: committeeId,
    p_title: title,
    p_description: description,
  });
  if (error) {
    const e = proposalError(error);
    return json({ error: e.error }, e.status);
  }
  return json({ proposal: { id } }, 201);
}

// Row-level security already limits this to proposals the person is involved in.
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Not logged in" }, 401);

  const org = new URL(request.url).searchParams.get("organization_id");
  let query = supabase.from("proposals").select("*").order("created_at", { ascending: false });
  if (org && UUID_RE.test(org)) query = query.eq("organization_id", org);

  const { data, error } = await query;
  if (error) return json({ error: error.message }, 500);
  return json({ proposals: data });
}
