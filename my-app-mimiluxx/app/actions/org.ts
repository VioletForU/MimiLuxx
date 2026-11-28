"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/siteUrl";
import { UUID_RE, requireCommitteeEditor, requireOrgManager } from "@/lib/orgAuth";
import { INVITE_LINK_ROLES, ORG_ASSIGNABLE_ROLES, type UserRole } from "@/lib/types/roles";
import type { OrgActionResult } from "@/lib/types/admin";
import type { InviteLinkResult } from "@/lib/types/orgHub";

/**
 * Who may call what (checked here, and again by row-level security in 015_org_hub.sql):
 *   President, Adviser (Coordinator), Admin ... everything below
 *   Committee Head ........................... updateCommittee, addCommitteeMember,
 *                                              removeCommitteeMember for THEIR committee
 * The President row is never touched here: only an Admin appoints or changes a president.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Supabase = Awaited<ReturnType<typeof requireOrgManager>>["supabase"];

function fail(e: unknown): OrgActionResult {
  return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
}

function isAssignable(role: string) {
  return (ORG_ASSIGNABLE_ROLES as string[]).includes(role);
}

/** Re-renders every page of the organization hub (overview, members, committees, ...). */
function refresh() {
  revalidatePath("/orgs/[slug]", "layout");
}

async function checkCommittee(supabase: Supabase, organizationId: string, committeeId: string | null) {
  if (!committeeId) return null;
  if (!UUID_RE.test(committeeId)) throw new Error("Invalid committee id");
  const { data } = await supabase
    .from("committees")
    .select("id")
    .eq("id", committeeId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!data) throw new Error("That committee isn't part of this organization.");
  return committeeId;
}

/** A committee normally has one head: when someone is made head, the others go back to Member. */
async function demoteOtherHeads(supabase: Supabase, organizationId: string, committeeId: string, keepMemberId: string) {
  const { error } = await supabase
    .from("organization_members")
    .update({ role: "Member" })
    .eq("organization_id", organizationId)
    .eq("committee_id", committeeId)
    .eq("role", "Committee Head")
    .neq("id", keepMemberId);
  if (error) throw new Error(error.message);
}

// ------------------------------------------------------------- committees --

export async function addCommittee(
  organizationId: string,
  name: string,
  description = ""
): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    const clean = name.trim();
    const about = description.trim();
    if (clean.length < 2 || clean.length > 60) throw new Error("Committee names must be 2 to 60 characters.");
    if (about.length > 280) throw new Error("Keep the description under 280 characters.");

    const { error } = await supabase
      .from("committees")
      .insert({ organization_id: organizationId, name: clean, description: about || null, created_by: user.id });
    if (error) {
      throw new Error(
        error.code === "23505" ? "This organization already has a committee with that name." : error.message
      );
    }
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Rename or re-describe a committee. A manager, or that committee's own head. */
export async function updateCommittee(
  organizationId: string,
  committeeId: string,
  changes: { name: string; description: string }
): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireCommitteeEditor(organizationId, committeeId);
    const name = changes.name.trim();
    const about = changes.description.trim();
    if (name.length < 2 || name.length > 60) throw new Error("Committee names must be 2 to 60 characters.");
    if (about.length > 280) throw new Error("Keep the description under 280 characters.");

    const { data, error } = await supabase
      .from("committees")
      .update({ name, description: about || null })
      .eq("id", committeeId)
      .eq("organization_id", organizationId)
      .select("id");
    if (error) {
      throw new Error(
        error.code === "23505" ? "This organization already has a committee with that name." : error.message
      );
    }
    if (!data || data.length === 0) throw new Error("You can't edit this committee.");
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeCommittee(organizationId: string, committeeId: string): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(committeeId)) throw new Error("Invalid committee id");

    // Deleting a committee leaves its people in the organization with no committee.
    // A head without a committee would be an invalid state, so they go back to Member first.
    const demote = await supabase
      .from("organization_members")
      .update({ role: "Member" })
      .eq("organization_id", organizationId)
      .eq("committee_id", committeeId)
      .eq("role", "Committee Head");
    if (demote.error) throw new Error(demote.error.message);

    const { error } = await supabase
      .from("committees")
      .delete()
      .eq("id", committeeId)
      .eq("organization_id", organizationId);
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Make one member the head of a committee (or pass null to leave it without a head). Managers only. */
export async function setCommitteeHead(
  organizationId: string,
  committeeId: string,
  memberId: string | null
): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireOrgManager(organizationId);
    await checkCommittee(supabase, organizationId, committeeId);

    if (memberId === null) {
      const { error } = await supabase
        .from("organization_members")
        .update({ role: "Member" })
        .eq("organization_id", organizationId)
        .eq("committee_id", committeeId)
        .eq("role", "Committee Head");
      if (error) throw new Error(error.message);
      refresh();
      return { ok: true, message: "Head removed. The committee has no head now." };
    }

    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");
    const { data: target } = await supabase
      .from("organization_members")
      .select("id, role")
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!target) throw new Error("That member could not be found.");
    if (target.role !== "Member" && target.role !== "Committee Head") {
      throw new Error("Only members can lead a committee. Change their organization role first.");
    }

    const { data, error } = await supabase
      .from("organization_members")
      .update({ role: "Committee Head", committee_id: committeeId })
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error("That member can't be changed here.");

    await demoteOtherHeads(supabase, organizationId, committeeId, memberId);
    refresh();
    return { ok: true, message: "Committee head updated." };
  } catch (e) {
    return fail(e);
  }
}

/** Put a member in a committee. A head may only take people who aren't in one yet. */
export async function addCommitteeMember(
  organizationId: string,
  committeeId: string,
  memberId: string
): Promise<OrgActionResult> {
  try {
    const { supabase, isManager } = await requireCommitteeEditor(organizationId, committeeId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");
    await checkCommittee(supabase, organizationId, committeeId);

    const { data: target } = await supabase
      .from("organization_members")
      .select("id, role, committee_id")
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!target) throw new Error("That member could not be found.");
    if (target.role === "President") throw new Error("The President can only be changed by an Admin.");
    if (target.role === "Committee Head") {
      throw new Error("That person leads another committee. Remove them as head first.");
    }
    if (!isManager && (target.role !== "Member" || target.committee_id !== null)) {
      throw new Error("You can only add members who aren't in a committee yet.");
    }

    const { data, error } = await supabase
      .from("organization_members")
      .update({ committee_id: committeeId })
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error("That member can't be changed here.");
    refresh();
    return { ok: true, message: "Member added to the committee." };
  } catch (e) {
    return fail(e);
  }
}

/** Take a member out of a committee. Only a manager can take out the head. */
export async function removeCommitteeMember(
  organizationId: string,
  committeeId: string,
  memberId: string
): Promise<OrgActionResult> {
  try {
    const { supabase, isManager } = await requireCommitteeEditor(organizationId, committeeId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");

    const { data: target } = await supabase
      .from("organization_members")
      .select("id, role, committee_id")
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!target || target.committee_id !== committeeId) throw new Error("That person isn't in this committee.");
    if (target.role === "Committee Head" && !isManager) {
      throw new Error("Only the President or an Adviser can remove a committee head.");
    }

    const { data, error } = await supabase
      .from("organization_members")
      .update(target.role === "Committee Head" ? { committee_id: null, role: "Member" } : { committee_id: null })
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error("That member can't be changed here.");
    refresh();
    return { ok: true, message: "Member removed from the committee." };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- members --

export async function inviteMember(
  organizationId: string,
  rawEmail: string,
  role: UserRole,
  committeeId: string | null
): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    const email = rawEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new Error("Enter a valid email address.");
    if (!isAssignable(role)) throw new Error("That role can't be given by invite.");
    const committee = await checkCommittee(supabase, organizationId, committeeId);
    if (role === "Committee Head" && !committee) throw new Error("Choose which committee they will lead.");

    const admin = createAdminClient();

    // Already has an account: add them straight away (there is no mailer for
    // existing users, and the inviter knows who they are inviting).
    const { data: existingId } = await admin.rpc("find_user_id_by_email", { p_email: email });
    if (existingId) {
      const { error } = await supabase.from("organization_members").insert({
        organization_id: organizationId,
        user_id: existingId,
        role,
        committee_id: committee,
      });
      if (error) {
        throw new Error(error.code === "23505" ? "That person is already a member." : error.message);
      }
      refresh();
      return { ok: true, message: `${email} already has an account, so they were added right away.` };
    }

    // New person: record the invite, then email them. They join automatically
    // the first time they sign in (claim_my_invites).
    const { data: invite, error: inviteError } = await supabase
      .from("organization_invites")
      .insert({ organization_id: organizationId, email, role, committee_id: committee, invited_by: user.id })
      .select("id")
      .single();
    if (inviteError || !invite) {
      throw new Error(
        inviteError?.code === "23505"
          ? "That email already has a pending invite."
          : inviteError?.message ?? "Could not save the invite."
      );
    }

    const local = email.split("@")[0].replace(/[^A-Za-z0-9_.]/g, "").slice(0, 12) || "member";
    const username = `${local}${Math.random().toString(36).slice(2, 6)}`;
    const { error: mailError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${await siteUrl()}/auth/confirm?next=/reset-password`,
      data: { full_name: local, username },
    });
    if (mailError) {
      await supabase.from("organization_invites").delete().eq("id", invite.id);
      throw new Error(`Could not send the email: ${mailError.message}`);
    }

    refresh();
    return { ok: true, message: `Invite sent to ${email}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeInvite(organizationId: string, inviteId: string): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(inviteId)) throw new Error("Invalid invite id");
    const { error } = await supabase
      .from("organization_invites")
      .delete()
      .eq("id", inviteId)
      .eq("organization_id", organizationId);
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Create a shareable join link with a fixed role. Anyone who opens it while signed in
 * joins with that role, until it expires, runs out of uses or is revoked.
 */
export async function createInviteLink(
  organizationId: string,
  options: { role: UserRole; committeeId: string | null; expiresInDays: number; maxUses: number | null }
): Promise<InviteLinkResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    if (!(INVITE_LINK_ROLES as string[]).includes(options.role)) {
      throw new Error("Links can't give that role. Use an email invite for Advisers.");
    }
    const committee = await checkCommittee(supabase, organizationId, options.committeeId);
    if (options.role === "Committee Head" && !committee) throw new Error("Choose which committee they will lead.");

    const days = Math.floor(options.expiresInDays);
    if (!Number.isFinite(days) || days < 1 || days > 90) throw new Error("A link can last from 1 to 90 days.");
    let maxUses: number | null = null;
    if (options.maxUses !== null) {
      maxUses = Math.floor(options.maxUses);
      if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 1000) throw new Error("Uses must be between 1 and 1000.");
    }

    const { data, error } = await supabase
      .from("organization_invite_links")
      .insert({
        organization_id: organizationId,
        role: options.role,
        committee_id: committee,
        max_uses: maxUses,
        expires_at: new Date(Date.now() + days * 86_400_000).toISOString(),
        created_by: user.id,
      })
      .select("token")
      .single();
    if (error || !data) {
      throw new Error(
        /organization_invite_links|schema cache/.test(error?.message ?? "")
          ? "Invite links aren't set up yet. Run supabase/migrations/015_org_hub.sql."
          : error?.message ?? "Could not create the link."
      );
    }
    refresh();
    return { ok: true, token: data.token as string };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

export async function revokeInviteLink(organizationId: string, linkId: string): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(linkId)) throw new Error("Invalid link id");
    const { error } = await supabase
      .from("organization_invite_links")
      .delete()
      .eq("id", linkId)
      .eq("organization_id", organizationId);
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Change someone's organization role and/or committee. Managers only. */
export async function updateMember(
  organizationId: string,
  memberId: string,
  changes: { role?: UserRole; committeeId?: string | null }
): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");

    const { data: target } = await supabase
      .from("organization_members")
      .select("id, user_id, role, committee_id")
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!target) throw new Error("That member could not be found.");
    if (target.role === "President") throw new Error("The President can only be changed by an Admin.");
    if (changes.role !== undefined && target.user_id === user.id) {
      throw new Error("You can't change your own role. Ask the President or an Admin.");
    }

    const update: { role?: string; committee_id?: string | null } = {};
    if (changes.role !== undefined) {
      if (!isAssignable(changes.role)) throw new Error("That role can't be given here.");
      update.role = changes.role;
    }
    if (changes.committeeId !== undefined) {
      update.committee_id = await checkCommittee(supabase, organizationId, changes.committeeId);
    }
    if (Object.keys(update).length === 0) return { ok: true };

    const nextRole = update.role ?? (target.role as string);
    const nextCommittee = update.committee_id !== undefined ? update.committee_id : (target.committee_id as string | null);
    if (nextRole === "Committee Head" && !nextCommittee) {
      throw new Error("A Committee Head needs a committee. Choose one first.");
    }

    // The President row is protected by the database rules too, so this matches nobody for it.
    const { data, error } = await supabase
      .from("organization_members")
      .update(update)
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .neq("role", "President")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error("That member can't be changed here.");

    if (nextRole === "Committee Head" && nextCommittee) {
      await demoteOtherHeads(supabase, organizationId, nextCommittee, memberId);
    }
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMember(organizationId: string, memberId: string): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");

    const { data: target } = await supabase
      .from("organization_members")
      .select("user_id")
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (target?.user_id === user.id) throw new Error("You can't remove yourself from the organization.");

    const { data, error } = await supabase
      .from("organization_members")
      .delete()
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .neq("role", "President")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error("That member can't be removed here.");
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
