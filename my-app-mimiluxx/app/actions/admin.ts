"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ROLES, isPanelAdmin, type UserRole } from "@/lib/types/roles";
import { ATTACHMENT_BUCKET } from "@/lib/attachments";
import { MEMBER_FILES_BUCKET } from "@/lib/memberFiles";
import type { ActionResult, DeletableKind, UserDeleteImpact, UserDeleteImpactResult } from "@/lib/types/admin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Which table each kind of deletable data lives in. Anything not listed here
// cannot be deleted through the admin panel.
const DELETABLE_TABLES: Record<DeletableKind, string> = {
  organization: "organizations",
  committee: "committees",
  proposal: "proposals",
  task: "tasks",
};

// Server actions are public HTTP endpoints, so the admin check has to live
// inside every action, not just on the page that calls them.
async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  const { data, error } = await createAdminClient()
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (error || !isPanelAdmin(data?.role)) throw new Error("Forbidden");
  return user;
}

function fail(e: unknown): ActionResult {
  return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
}

function dbMessage(error: { code?: string; message: string }, duplicate: string) {
  return error.code === "23505" ? duplicate : error.message;
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export async function updateUserRole(userId: string, newRole: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    if (!UUID_RE.test(userId)) throw new Error("Invalid user id");
    if (!ROLES.includes(newRole as UserRole)) throw new Error("Invalid role");
    if (admin.id === userId) throw new Error("You cannot change your own role");

    const { error } = await createAdminClient()
      .from("profiles")
      .update({ role: newRole, updated_at: new Date().toISOString() })
      .eq("id", userId);

    if (error) throw new Error(error.message);
    revalidatePath("/admin");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteContent(kind: DeletableKind, id: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    const table = DELETABLE_TABLES[kind];
    if (!table) throw new Error("Unknown kind of data");
    if (!UUID_RE.test(id)) throw new Error("Invalid id");

    const { error } = await createAdminClient().from(table).delete().eq("id", id);

    if (error) throw new Error(error.message);
    revalidatePath("/admin");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// Creating an organization also appoints its president. The organization is
// recorded as created by the president, so it counts toward their limit and
// they show up as the owner.
export async function createOrganization(name: string, presidentId: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 60) {
      throw new Error("Organization names must be 2 to 60 characters.");
    }
    const slug = slugify(clean);
    if (!slug) throw new Error("Use some letters or numbers in the name.");
    if (!UUID_RE.test(presidentId)) throw new Error("Pick who will be the president.");

    const admin = createAdminClient();
    const { data: person } = await admin.from("profiles").select("id").eq("id", presidentId).maybeSingle();
    if (!person) throw new Error("That person doesn't have an account.");

    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: clean, slug, created_by: presidentId })
      .select("id")
      .single();
    if (error || !org) {
      throw new Error(dbMessage(error ?? { message: "Could not create the organization." }, "An organization with that name already exists."));
    }

    const { error: presidentError } = await admin.rpc("set_org_president", {
      p_org: org.id,
      p_user: presidentId,
    });
    if (presidentError) {
      await admin.from("organizations").delete().eq("id", org.id);
      throw new Error(presidentError.message);
    }

    revalidatePath("/admin");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setOrgPresident(organizationId: string, presidentId: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!UUID_RE.test(organizationId) || !UUID_RE.test(presidentId)) throw new Error("Invalid id");

    const admin = createAdminClient();
    const { data: person } = await admin.from("profiles").select("id").eq("id", presidentId).maybeSingle();
    if (!person) throw new Error("That person doesn't have an account.");

    const { error } = await admin.rpc("set_org_president", { p_org: organizationId, p_user: presidentId });
    if (error) throw new Error(error.message);

    revalidatePath("/admin");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function createCommittee(organizationId: string, name: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!UUID_RE.test(organizationId)) throw new Error("Invalid organization id");
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 60) {
      throw new Error("Committee names must be 2 to 60 characters.");
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error("Unauthorized");

    const { error } = await supabase
      .from("committees")
      .insert({ organization_id: organizationId, name: clean, created_by: user.id });

    if (error) {
      throw new Error(dbMessage(error, "That organization already has a committee with that name."));
    }
    revalidatePath("/admin");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- delete user --

async function countRows(table: string, column: string, userId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq(column, userId);
  if (error) throw new Error(`Could not check ${table}: ${error.message}`);
  return count ?? 0;
}

async function loadDeleteImpact(adminId: string, userId: string): Promise<UserDeleteImpact> {
  if (!UUID_RE.test(userId)) throw new Error("Invalid user id");
  if (adminId === userId) throw new Error("You cannot delete your own account.");

  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("id, role").eq("id", userId).maybeSingle();
  if (!target) throw new Error("That user no longer exists.");

  const [tasks, proposals, attachments, memberFiles, memberships, presidentRows, adminCount] = await Promise.all([
    countRows("tasks", "user_id", userId),
    countRows("proposals", "submitted_by", userId),
    countRows("task_attachments", "user_id", userId),
    countRows("member_files", "owner_id", userId),
    countRows("organization_members", "user_id", userId),
    admin
      .from("organization_members")
      .select("organization_id, organizations(name)")
      .eq("user_id", userId)
      .eq("role", "President"),
    admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "Admin"),
  ]);

  const presidentOf = ((presidentRows.data ?? []) as unknown as { organizations: { name: string } | { name: string }[] | null }[])
    .map((r) => (Array.isArray(r.organizations) ? r.organizations[0]?.name : r.organizations?.name))
    .filter((n): n is string => Boolean(n));

  return {
    tasks,
    proposals,
    files: attachments + memberFiles,
    memberships,
    presidentOf,
    lastAdmin: target.role === "Admin" && (adminCount.count ?? 0) <= 1,
  };
}

function blockerFor(impact: UserDeleteImpact): string | null {
  if (impact.lastAdmin) return "This is the last Admin. Make someone else an Admin first.";
  if (impact.presidentOf.length > 0) {
    return `They are the president of ${impact.presidentOf.join(", ")}. Appoint a new president in the Content tab first.`;
  }
  return null;
}

export async function getUserDeleteImpact(userId: string): Promise<UserDeleteImpactResult> {
  try {
    const me = await requireAdmin();
    return { ok: true, impact: await loadDeleteImpact(me.id, userId) };
  } catch (e) {
    return fail(e) as UserDeleteImpactResult;
  }
}

// Permanently deletes the account. Everything is re-checked here because the
// confirmation dialog is only a convenience: this is a public endpoint.
export async function deleteUser(userId: string): Promise<ActionResult> {
  try {
    const me = await requireAdmin();
    const impact = await loadDeleteImpact(me.id, userId);
    const blocker = blockerFor(impact);
    if (blocker) throw new Error(blocker);

    const admin = createAdminClient();

    // Organizations they created but no longer lead: hand the "created by" record to the
    // current president so no organization is orphaned or removed with the account.
    // (The service key skips organizations_guard, so this update is allowed.)
    const { data: created } = await admin.from("organizations").select("id").eq("created_by", userId);
    for (const org of created ?? []) {
      const { data: pres } = await admin
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", org.id)
        .eq("role", "President")
        .neq("user_id", userId)
        .maybeSingle();
      if (!pres) {
        throw new Error("They created an organization that has no other president. Appoint one in the Content tab first.");
      }
      const { error } = await admin.from("organizations").update({ created_by: pres.user_id }).eq("id", org.id);
      if (error) throw new Error(`Could not transfer an organization they created: ${error.message}`);
    }

    // The database removes rows, not stored files, so collect their paths first and
    // delete the files after the account is gone (a failed delete then loses nothing).
    const [{ data: taskFiles }, { data: memberFiles }] = await Promise.all([
      admin.from("task_attachments").select("path").eq("user_id", userId),
      admin.from("member_files").select("path").eq("owner_id", userId),
    ]);

    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      throw new Error(
        "The account could not be deleted, usually because other records still point to it. " +
          `Remove or reassign their content first. (${deleteError.message})`
      );
    }

    // If profiles is not linked to the auth user, make sure no orphaned profile is left behind.
    await admin.from("profiles").delete().eq("id", userId);

    const cleanup = async (bucket: string, rows: { path: string }[] | null) => {
      const paths = (rows ?? []).map((r) => r.path).filter(Boolean);
      for (let i = 0; i < paths.length; i += 100) {
        await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
      }
    };
    // Best effort: the account is already deleted, so a storage hiccup must not report failure.
    await Promise.allSettled([cleanup(ATTACHMENT_BUCKET, taskFiles), cleanup(MEMBER_FILES_BUCKET, memberFiles)]);

    revalidatePath("/admin");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
