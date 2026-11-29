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

export type AssigneeOption = { userId: string; name: string };

/** For each organization, the members a task can be handed to (names come from get_org_members, 015). */
export async function listAssignees(supabase: Supabase, organizationIds: string[]): Promise<Record<string, AssigneeOption[]>> {
  const out: Record<string, AssigneeOption[]> = {};
  await Promise.all(
    organizationIds.map(async (orgId) => {
      const { data } = await supabase.rpc("get_org_members", { p_org: orgId });
      out[orgId] = ((data ?? []) as { user_id: string; full_name: string | null; username: string | null }[]).map((m) => ({
        userId: m.user_id,
        name: m.full_name?.trim() || m.username?.trim() || "Member",
      }));
    })
  );
  return out;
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

/**
 * Turns the "assigned to" a request asks for into a checked user id (or null for nobody).
 * Only organization tasks can be assigned, and only to a member of that organization.
 */
export async function resolveAssignee(supabase: Supabase, organizationId: string | null, raw: unknown): Promise<string | null> {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string" || !UUID_RE.test(raw)) throw new Error("Choose a valid person.");
  if (!organizationId) throw new Error("Only organization tasks can be assigned to someone.");
  const { data: member } = await supabase
    .from("organization_members")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("user_id", raw)
    .maybeSingle();
  if (!member) throw new Error("That person isn't a member of this organization.");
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
