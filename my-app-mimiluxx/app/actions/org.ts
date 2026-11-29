"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/siteUrl";
import { UUID_RE, requireCommitteeEditor, requireOrgManager } from "@/lib/orgAuth";
import { INVITE_LINK_ROLES, ORG_ASSIGNABLE_ROLES, type UserRole } from "@/lib/types/roles";
import type { OrgActionResult } from "@/lib/types/admin";
import type { InviteLinkResult } from "@/lib/types/orgHub";
import { safely } from "@/lib/notify/core";
import { emailInviteLink, isLeadershipRole, notifyOrgChange } from "@/lib/notify/events";

/**
 * Who may call what (checked here, and again by row-level security in 015 and 016):
 *   President, Adviser (Coordinator), Admin ... everything below
 *   Committee Head ........................... updateCommittee, addCommitteeMember,
 *                                              removeCommitteeMember for a committee THEY lead
 *
 * A member can belong to several committees and lead some of them. The committee_memberships
 * table is the source of truth; organization_members.committee_id / role are derived from it
 * by the database, so these actions only ever write to committee_memberships.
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

async function memberRow(supabase: Supabase, organizationId: string, memberId: string) {
  const { data } = await supabase
    .from("organization_members")
    .select("id, user_id, role")
    .eq("id", memberId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!data) throw new Error("That member could not be found.");
  return data as { id: string; user_id: string; role: string };
}

/** Does this committee already have a head? (False if the memberships table isn't set up yet.) */
async function committeeHasHead(supabase: Supabase, committeeId: string, exceptMemberId?: string) {
  let q = supabase.from("committee_memberships").select("member_id").eq("committee_id", committeeId).eq("is_head", true);
  if (exceptMemberId) q = q.neq("member_id", exceptMemberId);
  const { data, error } = await q.limit(1);
  return !error && (data?.length ?? 0) > 0;
}

/** The friendly version of "run 016" for when the memberships table is missing. */
function membershipError(message: string) {
  return /committee_memberships|schema cache/.test(message)
    ? "Multiple committees aren't set up yet. Run supabase/migrations/016_multi_committee_task_scope.sql."
    : message;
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

    // Its memberships go with it, and the database turns anyone who led only this
    // committee back into a plain Member (016_multi_committee_task_scope.sql).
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

/**
 * Make one member the head of a committee (or pass null to leave it without a head).
 * Managers only. Someone can lead several committees; each committee has one head.
 */
export async function setCommitteeHead(
  organizationId: string,
  committeeId: string,
  memberId: string | null
): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    await checkCommittee(supabase, organizationId, committeeId);

    if (memberId === null) {
      const { error } = await supabase
        .from("committee_memberships")
        .update({ is_head: false })
        .eq("committee_id", committeeId)
        .eq("is_head", true);
      if (error) throw new Error(membershipError(error.message));
      refresh();
      return { ok: true, message: "Head removed. The committee has no head now." };
    }

    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");
    const target = await memberRow(supabase, organizationId, memberId);
    if (target.role !== "Member" && target.role !== "Committee Head") {
      throw new Error("Only members can lead a committee. Change their organization role first.");
    }

    // One head per committee: step the current head down first, then promote.
    const demote = await supabase
      .from("committee_memberships")
      .update({ is_head: false })
      .eq("committee_id", committeeId)
      .eq("is_head", true)
      .neq("member_id", memberId);
    if (demote.error) throw new Error(membershipError(demote.error.message));

    // Was this person already the head? Then saving again is not news.
    const { data: before } = await supabase
      .from("committee_memberships")
      .select("is_head")
      .eq("member_id", memberId)
      .eq("committee_id", committeeId)
      .maybeSingle();

    // Adds them to the committee if they weren't in it yet.
    const { error } = await supabase
      .from("committee_memberships")
      .upsert({ member_id: memberId, committee_id: committeeId, is_head: true }, { onConflict: "member_id,committee_id" });
    if (error) throw new Error(membershipError(error.message));

    // Email the new head (after the change is saved; a failed email changes nothing).
    if (!before?.is_head) {
      await notifyOrgChange({ organizationId, targetUserId: target.user_id, actorId: user.id, change: { type: "committee_head", committeeId } });
    }

    refresh();
    return { ok: true, message: "Committee head updated." };
  } catch (e) {
    return fail(e);
  }
}

/** Add a member to a committee. They can stay in their other committees. */
export async function addCommitteeMember(
  organizationId: string,
  committeeId: string,
  memberId: string
): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireCommitteeEditor(organizationId, committeeId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");
    await checkCommittee(supabase, organizationId, committeeId);

    const target = await memberRow(supabase, organizationId, memberId);
    if (target.role === "President") throw new Error("The President can only be changed by an Admin.");

    const { error } = await supabase
      .from("committee_memberships")
      .insert({ member_id: memberId, committee_id: committeeId, is_head: false });
    if (error) {
      throw new Error(error.code === "23505" ? "That person is already in this committee." : membershipError(error.message));
    }
    await notifyOrgChange({ organizationId, targetUserId: target.user_id, actorId: user.id, change: { type: "committee_added", committeeId } });
    refresh();
    return { ok: true, message: "Member added to the committee." };
  } catch (e) {
    return fail(e);
  }
}

/** Take a member out of ONE committee (their other committees are untouched). Only a manager can take out the head. */
export async function removeCommitteeMember(
  organizationId: string,
  committeeId: string,
  memberId: string
): Promise<OrgActionResult> {
  try {
    const { supabase, isManager } = await requireCommitteeEditor(organizationId, committeeId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");

    const { data: link } = await supabase
      .from("committee_memberships")
      .select("is_head")
      .eq("member_id", memberId)
      .eq("committee_id", committeeId)
      .maybeSingle();
    if (!link) throw new Error("That person isn't in this committee.");
    if (link.is_head && !isManager) throw new Error("Only the President or an Adviser can remove a committee head.");

    const { data, error } = await supabase
      .from("committee_memberships")
      .delete()
      .eq("member_id", memberId)
      .eq("committee_id", committeeId)
      .select("member_id");
    if (error) throw new Error(membershipError(error.message));
    if (!data || data.length === 0) throw new Error("That member can't be changed here.");
    refresh();
    return { ok: true, message: "Member removed from the committee." };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Set ALL the committees a member belongs to in one go, and which of them they lead.
 * Managers only. Making someone head of a committee replaces its current head.
 */
export async function setMemberCommittees(
  organizationId: string,
  memberId: string,
  items: { committeeId: string; isHead: boolean }[]
): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");

    const wanted = new Map<string, boolean>();
    for (const it of items) {
      if (!UUID_RE.test(it.committeeId)) throw new Error("Invalid committee id");
      wanted.set(it.committeeId, !!it.isHead);
    }
    const ids = Array.from(wanted.keys());

    const target = await memberRow(supabase, organizationId, memberId);
    if (target.role === "President") throw new Error("The President can only be changed by an Admin.");
    if (Array.from(wanted.values()).some(Boolean) && target.role !== "Member" && target.role !== "Committee Head") {
      throw new Error("Only members can lead a committee. Change their organization role first.");
    }

    if (ids.length > 0) {
      const { data: found } = await supabase.from("committees").select("id").eq("organization_id", organizationId).in("id", ids);
      if ((found?.length ?? 0) !== ids.length) throw new Error("One of those committees isn't part of this organization.");
    }

    const { data: current, error: currentError } = await supabase
      .from("committee_memberships")
      .select("committee_id, is_head")
      .eq("member_id", memberId);
    if (currentError) throw new Error(membershipError(currentError.message));

    const have = new Map(
      ((current ?? []) as { committee_id: string; is_head: boolean }[]).map((c) => [c.committee_id, c.is_head] as [string, boolean])
    );
    const toRemove = Array.from(have.keys()).filter((id) => !wanted.has(id));
    const newHeadOf = ids.filter((id) => wanted.get(id) && !have.get(id));

    if (toRemove.length > 0) {
      const { error } = await supabase.from("committee_memberships").delete().eq("member_id", memberId).in("committee_id", toRemove);
      if (error) throw new Error(membershipError(error.message));
    }

    // Step down anyone else heading a committee this person is about to lead (one head each).
    if (newHeadOf.length > 0) {
      const { error } = await supabase
        .from("committee_memberships")
        .update({ is_head: false })
        .in("committee_id", newHeadOf)
        .eq("is_head", true)
        .neq("member_id", memberId);
      if (error) throw new Error(membershipError(error.message));
    }

    // Step this person down where they should no longer lead (before promoting, so the one-head rule holds).
    const stepDown = ids.filter((id) => have.get(id) && !wanted.get(id));
    if (stepDown.length > 0) {
      const { error } = await supabase
        .from("committee_memberships")
        .update({ is_head: false })
        .eq("member_id", memberId)
        .in("committee_id", stepDown);
      if (error) throw new Error(membershipError(error.message));
    }

    if (ids.length > 0) {
      const { error } = await supabase
        .from("committee_memberships")
        .upsert(
          ids.map((committee_id) => ({ member_id: memberId, committee_id, is_head: wanted.get(committee_id) === true })),
          { onConflict: "member_id,committee_id" }
        );
      if (error) throw new Error(membershipError(error.message));
    }

    // Email only what actually changed: committees they were just added to, and ones they now lead.
    // (Saving the same list again changes nothing, so it sends nothing.)
    for (const committeeId of ids) {
      if (wanted.get(committeeId) && !have.get(committeeId)) {
        await notifyOrgChange({ organizationId, targetUserId: target.user_id, actorId: user.id, change: { type: "committee_head", committeeId } });
      } else if (!have.has(committeeId)) {
        await notifyOrgChange({ organizationId, targetUserId: target.user_id, actorId: user.id, change: { type: "committee_added", committeeId } });
      }
    }

    refresh();
    return { ok: true, message: "Committees updated." };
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
    if (role === "Committee Head" && committee && (await committeeHasHead(supabase, committee))) {
      throw new Error("That committee already has a head. Remove the current head first, or invite them as a Member.");
    }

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
      // They were added without any email going out, so tell them now.
      await notifyOrgChange({ organizationId, targetUserId: existingId as string, actorId: user.id, change: { type: "added_to_org", role } });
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
  options: { role: UserRole; committeeId: string | null; expiresInDays: number; maxUses: number | null; emailTo?: string }
): Promise<InviteLinkResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    if (!(INVITE_LINK_ROLES as string[]).includes(options.role)) {
      throw new Error("Links can't give that role. Use an email invite for Advisers.");
    }
    const committee = await checkCommittee(supabase, organizationId, options.committeeId);
    if (options.role === "Committee Head" && !committee) throw new Error("Choose which committee they will lead.");
    if (options.role === "Committee Head" && committee && (await committeeHasHead(supabase, committee))) {
      throw new Error("That committee already has a head. Remove the current head first, or use the Member role.");
    }

    const days = Math.floor(options.expiresInDays);
    if (!Number.isFinite(days) || days < 1 || days > 90) throw new Error("A link can last from 1 to 90 days.");
    let maxUses: number | null = null;
    if (options.maxUses !== null) {
      maxUses = Math.floor(options.maxUses);
      if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 1000) throw new Error("Uses must be between 1 and 1000.");
    }

    // Optional: email the link to these people (comma or space separated, up to 10).
    const recipients = Array.from(
      new Set((options.emailTo ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))
    );
    if (recipients.length > 10) throw new Error("You can email a link to at most 10 people at once.");
    const badEmail = recipients.find((e) => !EMAIL_RE.test(e));
    if (badEmail) throw new Error(`“${badEmail}” isn't a valid email address.`);

    const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
    const { data, error } = await supabase
      .from("organization_invite_links")
      .insert({
        organization_id: organizationId,
        role: options.role,
        committee_id: committee,
        max_uses: maxUses,
        expires_at: expiresAt,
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
    // The link exists now; emailing it can fail without losing it (the inviter can still copy it).
    let message: string | undefined;
    if (recipients.length > 0) {
      const sentTo: string[] = [];
      await safely("invite link", async () => {
        for (const to of recipients) {
          const r = await emailInviteLink({
            organizationId,
            token: data.token as string,
            to,
            role: options.role,
            committeeId: committee,
            invitedBy: user.id,
            expiresAt,
          });
          if (r.sent) sentTo.push(to);
        }
      });
      message =
        sentTo.length === recipients.length
          ? `Link created and emailed to ${sentTo.join(", ")}.`
          : sentTo.length > 0
            ? `Link created. Emailed ${sentTo.join(", ")}, but not everyone: copy the link and send it yourself.`
            : "Link created, but the email couldn't be sent. Copy the link and send it yourself.";
    }

    refresh();
    return { ok: true, token: data.token as string, ...(message ? { message } : {}) };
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

/**
 * Change someone's organization role. Managers only. "Committee Head" isn't a role you
 * hand out here: it follows from leading a committee (see setCommitteeHead).
 */
export async function updateMember(
  organizationId: string,
  memberId: string,
  changes: { role: UserRole }
): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(memberId)) throw new Error("Invalid member id");

    const target = await memberRow(supabase, organizationId, memberId);
    if (target.role === "President") throw new Error("The President can only be changed by an Admin.");
    if (target.user_id === user.id) throw new Error("You can't change your own role. Ask the President or an Admin.");
    if (!isAssignable(changes.role)) throw new Error("That role can't be given here.");
    if (changes.role === "Committee Head") {
      throw new Error("To make someone a committee head, choose them on the Committees tab.");
    }
    if (changes.role === target.role) return { ok: true };

    // Someone leading committees who becomes an officer stops leading them (heads are plain members of the organization).
    if (target.role === "Committee Head") {
      const { error } = await supabase.from("committee_memberships").update({ is_head: false }).eq("member_id", memberId);
      if (error) throw new Error(membershipError(error.message));
    }

    // The President row is protected by the database rules too, so this matches nobody for it.
    const { data, error } = await supabase
      .from("organization_members")
      .update({ role: changes.role })
      .eq("id", memberId)
      .eq("organization_id", organizationId)
      .neq("role", "President")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error("That member can't be changed here.");
    // Promotions to a leadership role get an email (a change back to plain Member does not).
    if (isLeadershipRole(changes.role)) {
      await notifyOrgChange({ organizationId, targetUserId: target.user_id, actorId: user.id, change: { type: "role", role: changes.role } });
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
