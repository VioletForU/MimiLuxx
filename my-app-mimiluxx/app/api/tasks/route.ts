import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveAssignees, resolveTaskOrg, syncAssignees, taskScopeError } from "@/lib/taskAccess";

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

  // Which organization is this for? Nothing / null means a personal task.
  let organizationId: string | null;
  try {
    organizationId = await resolveTaskOrg(supabase, user.id, body.organization_id);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid organization." }, { status: 403 });
  }

  let assigneeIds: string[];
  try {
    assigneeIds = await resolveAssignees(supabase, organizationId, body.assignee_ids);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid assignee." }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      user_id: user.id,
      title,
      description: body.description || null,
      status: body.status || "todo",
      due_date: body.due_date || null,
      // Only sent when set, so personal tasks keep working even before the migration is run.
      ...(organizationId ? { organization_id: organizationId } : {}),
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: taskScopeError(error.message) }, { status: 500 });
  }

  if (assigneeIds.length > 0) {
    const problem = await syncAssignees(supabase, data.id as string, assigneeIds);
    if (problem) {
      // Don't leave a half-made task behind.
      await supabase.from("tasks").delete().eq("id", data.id);
      return NextResponse.json({ error: problem }, { status: 500 });
    }
  }

  return NextResponse.json({ task: data }, { status: 201 });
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
    .from("tasks")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ tasks: data });
}