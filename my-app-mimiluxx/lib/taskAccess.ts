import type { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/orgAuth";
import { ORG_MANAGER_ROLES } from "@/lib/types/roles";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * A task is either PERSONAL (organization_id is null: only its owner sees it) or belongs
 * to an ORGANIZATION (every member can see it; its owner and the organization's
 * managers can edit it). The database enforces this (016_multi_committee_task_scope.sql);
 * these helpers give the API routes and pages friendly answers.
 */

export type TaskOrg = { id: string; name: string; slug: string };

/** The organizations this person belongs to: what they can file a task under. */
export async function listMyOrganizations(supabase: Supabase, userId: string): Promise<TaskOrg[]> {
  const { data: memberships, error } = await supabase
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userId);
  if (error || !memberships || memberships.length === 0) return [];

  const ids = memberships.map((m) => m.organization_id as string);
  const { data } = await supabase.from("organizations").select("id, name, slug").in("id", ids).order("name");
  return (data ?? []) as TaskOrg[];
}

/**
 * Turns the organization a request asks for into a checked id (or null for a personal task).
 * Throws an Error with a message that is safe to show when it isn't allowed.
 */
export async function resolveTaskOrg(supabase: Supabase, userId: string, raw: unknown): Promise<string | null> {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string" || !UUID_RE.test(raw)) throw new Error("Choose a valid organization.");

  const [{ data: member }, { data: profile }] = await Promise.all([
    supabase.from("organization_members").select("id").eq("organization_id", raw).eq("user_id", userId).maybeSingle(),
    supabase.from("profiles").select("role").eq("id", userId).maybeSingle(),
  ]);
  if (!member && profile?.role !== "Admin") throw new Error("You're not a member of that organization.");
  return raw;
}

async function managesOrg(supabase: Supabase, userId: string, organizationId: string): Promise<boolean> {
  const [{ data: member }, { data: profile }] = await Promise.all([
    supabase.from("organization_members").select("role").eq("organization_id", organizationId).eq("user_id", userId).maybeSingle(),
    supabase.from("profiles").select("role").eq("id", userId).maybeSingle(),
  ]);
  return profile?.role === "Admin" || (!!member?.role && (ORG_MANAGER_ROLES as string[]).includes(member.role as string));
}

export type TaskRow = {
  id: string;
  user_id: string;
  organization_id?: string | null;
  [key: string]: unknown;
};

/** Loads one task the person is allowed to SEE, and says what they may do with it. Null if they can't see it. */
export async function getTaskAccess(supabase: Supabase, userId: string, taskId: string) {
  if (!UUID_RE.test(taskId)) return null;
  const { data } = await supabase.from("tasks").select("*").eq("id", taskId).maybeSingle();
  if (!data) return null;

  const task = data as TaskRow;
  const organizationId = task.organization_id ?? null;
  const isOwner = task.user_id === userId;
  const canEdit = isOwner || (organizationId !== null && (await managesOrg(supabase, userId, organizationId)));

  let organizationName: string | null = null;
  if (organizationId) {
    const { data: org } = await supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle();
    organizationName = (org?.name as string | undefined) ?? null;
  }
  return { task, isOwner, canEdit, organizationName };
}

/** Friendly text for the "column doesn't exist yet" error that appears before the migration is run. */
export function taskScopeError(message: string): string {
  return /organization_id|schema cache/.test(message)
    ? "Organization tasks aren't set up yet. Run supabase/migrations/016_multi_committee_task_scope.sql."
    : message;
}

export type AssigneeOption = { user_id: string; name: string; avatarUrl?: string | null };

/** The people each organization's tasks can be assigned to: its members, by name. Keyed by organization id. */
export async function listAssignees(supabase: Supabase, organizationIds: string[]): Promise<Record<string, AssigneeOption[]>> {
  const result: Record<string, AssigneeOption[]> = {};
  await Promise.all(
    organizationIds.map(async (id) => {
      const { data } = await supabase.rpc("get_org_members", { p_org: id });
      const rows = (data ?? []) as { user_id: string; full_name?: string | null; username?: string | null; email?: string | null; avatar_url?: string | null }[];
      result[id] = rows
        .map((m) => ({ user_id: m.user_id, name: m.full_name || m.username || m.email || "Unnamed member", avatarUrl: m.avatar_url ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name));
    })
  );
  return result;
}

export const MAX_ASSIGNEES = 20;

/**
 * Checks the people a task is being assigned to. Returns the cleaned list of user ids (no
 * duplicates; empty means nobody). Throws a friendly Error if someone isn't a member of the
 * organization, or the task isn't an organization task.
 */
export async function resolveAssignees(
  supabase: Supabase,
  organizationId: string | null,
  raw: unknown
): Promise<string[]> {
  if (raw === null || raw === undefined || raw === "") return [];
  if (!Array.isArray(raw)) throw new Error("Choose valid people to assign.");
  const ids = Array.from(new Set(raw));
  if (ids.length === 0) return [];
  if (ids.length > MAX_ASSIGNEES) throw new Error(`A task can have at most ${MAX_ASSIGNEES} assignees.`);
  if (!ids.every((id): id is string => typeof id === "string" && UUID_RE.test(id))) {
    throw new Error("Choose valid people to assign.");
  }
  if (!organizationId) throw new Error("Only organization tasks can be assigned to someone.");
  const { data: members } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", organizationId)
    .in("user_id", ids);
  if ((members ?? []).length !== ids.length) throw new Error("Everyone assigned must be a member of the organization.");
  return ids;
}

/** Who a task is assigned to. Empty if nobody, or if migration 024 hasn't been run yet. */
export async function getAssigneeIds(supabase: Supabase, taskId: string): Promise<string[]> {
  const { data, error } = await supabase.from("task_assignees").select("user_id").eq("task_id", taskId);
  if (error) return [];
  return (data ?? []).map((r) => r.user_id as string);
}

/** Makes the task's assignees exactly `wanted`. Returns an error message, or null on success. */
export async function syncAssignees(supabase: Supabase, taskId: string, wanted: string[]): Promise<string | null> {
  const { data, error } = await supabase.from("task_assignees").select("user_id").eq("task_id", taskId);
  if (error) return assigneeSetupError(error.message);
  const current = (data ?? []).map((r) => r.user_id as string);
  const remove = current.filter((id) => !wanted.includes(id));
  const add = wanted.filter((id) => !current.includes(id));
  if (remove.length > 0) {
    const res = await supabase.from("task_assignees").delete().eq("task_id", taskId).in("user_id", remove);
    if (res.error) return assigneeSetupError(res.error.message);
  }
  if (add.length > 0) {
    const res = await supabase.from("task_assignees").insert(add.map((user_id) => ({ task_id: taskId, user_id })));
    if (res.error) return assigneeSetupError(res.error.message);
  }
  return null;
}

function assigneeSetupError(message: string): string {
  return /task_assignees|schema cache/.test(message)
    ? "Assigning tasks isn't set up yet. Run supabase/migrations/024_task_assignees.sql."
    : message;
}
