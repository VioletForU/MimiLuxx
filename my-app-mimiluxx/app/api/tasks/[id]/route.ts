import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAssigneeIds, getTaskAccess, resolveAssignees, resolveTaskOrg, syncAssignees, taskScopeError } from "@/lib/taskAccess";

type Params = { params: Promise<{ id: string }> };

const VALID_STATUSES = ["todo", "in_progress", "done", "blocked"];

const notLoggedIn = () => NextResponse.json({ error: "Not logged in" }, { status: 401 });
const notFound = () => NextResponse.json({ error: "Task not found" }, { status: 404 });
const forbidden = () => NextResponse.json({ error: "You can't change this task." }, { status: 403 });

/*
 * A task is personal (only its owner) or belongs to an organization (every member can see
 * it). Its owner can always edit it; the organization's President, Advisers and Admins can
 * edit and delete organization tasks too. Row-level security enforces the same rules.
 */

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return notLoggedIn();

  const access = await getTaskAccess(supabase, user.id, id);
  if (!access) return notFound();

  return NextResponse.json({
    task: access.task,
    is_owner: access.isOwner,
    can_edit: access.canEdit,
    organization_name: access.organizationName,
    assignee_ids: await getAssigneeIds(supabase, id),
  });
}

export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return notLoggedIn();

  const access = await getTaskAccess(supabase, user.id, id);
  if (!access) return notFound();
  if (!access.canEdit) return forbidden();

  const body = await request.json();
  const title = String(body.title ?? "").trim();

  if (!title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }

  const update: Record<string, unknown> = {
    title,
    description: body.description || null,
    status: body.status || "todo",
    due_date: body.due_date || null,
    updated_at: new Date().toISOString(),
  };

  // Only the owner can move a task between "just me" and an organization.
  if (access.isOwner && "organization_id" in body) {
    try {
      update.organization_id = await resolveTaskOrg(supabase, user.id, body.organization_id);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid organization." }, { status: 403 });
    }
  }

  // Who it's assigned to, checked against the organization the task ends up in. Left alone when the
  // caller doesn't send it (a move to another organization clears it in the database).
  let assigneeIds: string[] | null = null;
  if ("assignee_ids" in body) {
    const finalOrg = "organization_id" in update
      ? (update.organization_id as string | null)
      : ((access.task.organization_id as string | null | undefined) ?? null);
    try {
      assigneeIds = await resolveAssignees(supabase, finalOrg, body.assignee_ids);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid assignees." }, { status: 400 });
    }
  }

  const { data, error } = await supabase.from("tasks").update(update).eq("id", id).select().single();

  if (error || !data) {
    return NextResponse.json({ error: error ? taskScopeError(error.message) : "Could not update task" }, { status: 500 });
  }

  if (assigneeIds !== null) {
    const problem = await syncAssignees(supabase, id, assigneeIds);
    if (problem) return NextResponse.json({ error: problem }, { status: 500 });
  }

  return NextResponse.json({ task: data });
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return notLoggedIn();

  const body = await request.json();
  const status = body.status;

  if (!VALID_STATUSES.includes(status)) {
    return NextResponse.json({ error: `Status must be one of: ${VALID_STATUSES.join(", ")}` }, { status: 400 });
  }

  const access = await getTaskAccess(supabase, user.id, id);
  if (!access) return notFound();
  if (!access.canEdit) return forbidden();

  const { data, error } = await supabase
    .from("tasks")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Could not update status" }, { status: 500 });
  }

  return NextResponse.json({ task: data });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return notLoggedIn();

  const access = await getTaskAccess(supabase, user.id, id);
  if (!access) return notFound();
  if (!access.canEdit) return forbidden();

  // Remember the files first: deleting the task cascades the attachment rows, but not the files in Storage.
  // Attachments are private to whoever added them, so only the owner can see (and clean up) theirs.
  // (If the attachments table doesn't exist yet this simply returns nothing.)
  const { data: files } = access.isOwner
    ? await supabase.from("task_attachments").select("path").eq("task_id", id).eq("user_id", user.id)
    : { data: null };

  const { error } = await supabase.from("tasks").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Only after the task is really gone: clean up its files (best effort; an orphan is harmless and invisible).
  const paths = (files ?? []).map((f) => f.path as string);
  if (paths.length > 0) {
    await supabase.storage.from("task-files").remove(paths);
  }

  return NextResponse.json({ success: true });
}
