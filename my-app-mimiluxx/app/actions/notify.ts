"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/siteUrl";
import { folderFilesEmail, isEmailConfigured, sendEmail } from "@/lib/email";
import { PREF, appLink, deliver, loadActorName, loadOrg, loadRecipients } from "@/lib/notify/core";
import { renderEmail } from "@/lib/notify/templates";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IDS = 20;
const RECENT_MS = 15 * 60 * 1000;

export type EmailResult = { sent: boolean; reason?: string };

/**
 * Emails a member that someone else just added files to their folder.
 * Called by the browser right after an upload, but it trusts nothing the browser says:
 * it re-reads the files as the signed-in person (so the database's access rules apply),
 * only counts files they themselves uploaded into someone else's folder in the last
 * 15 minutes, and marks each file so it can only ever be announced once.
 * Failures never affect the upload itself.
 */
export async function emailFolderUpload(fileIds: string[]): Promise<EmailResult> {
  try {
    if (!isEmailConfigured()) return { sent: false, reason: "not-configured" };
    if (!Array.isArray(fileIds) || fileIds.length === 0 || fileIds.length > MAX_IDS || !fileIds.every((id) => UUID_RE.test(id))) {
      return { sent: false, reason: "bad-request" };
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { sent: false, reason: "unauthorized" };

    const { data: rows } = await supabase
      .from("member_files")
      .select("id, organization_id, owner_id, uploaded_by, file_name, folder_id, created_at, email_notified_at")
      .in("id", fileIds);

    const mine = (rows ?? []).filter(
      (r) =>
        r.uploaded_by === user.id &&
        r.owner_id !== user.id &&
        !r.email_notified_at &&
        Date.now() - new Date(r.created_at as string).getTime() < RECENT_MS
    );
    if (mine.length === 0) return { sent: false, reason: "nothing-to-send" };

    // One email is about one folder.
    const { owner_id: ownerId, organization_id: orgId, folder_id: folderId } = mine[0];
    const batch = mine.filter((r) => r.owner_id === ownerId && r.organization_id === orgId && r.folder_id === folderId);

    const admin = createAdminClient();

    // Claim the files first, so two simultaneous requests cannot both send.
    const { data: claimed } = await admin
      .from("member_files")
      .update({ email_notified_at: new Date().toISOString() })
      .in("id", batch.map((r) => r.id as string))
      .is("email_notified_at", null)
      .select("id, file_name");
    if (!claimed || claimed.length === 0) return { sent: false, reason: "already-sent" };
    const unclaim = () =>
      admin.from("member_files").update({ email_notified_at: null }).in("id", claimed.map((c) => c.id as string));

    const [{ data: ownerProfile }, { data: leadProfile }, { data: org }, { data: membership }, authUser] = await Promise.all([
      admin.from("profiles").select("notif_prefs").eq("id", ownerId).maybeSingle(),
      admin.from("profiles").select("full_name, username").eq("id", user.id).maybeSingle(),
      admin.from("organizations").select("name, slug").eq("id", orgId).maybeSingle(),
      admin.from("organization_members").select("committee_id").eq("organization_id", orgId).eq("user_id", ownerId).maybeSingle(),
      admin.auth.admin.getUserById(ownerId as string),
    ]);

    // Respect the Email switch under Settings > Notifications > Folder activity (on by default).
    const prefs = (ownerProfile?.notif_prefs ?? {}) as Record<string, boolean>;
    const to = authUser.data.user?.email;
    if (prefs.folder_files_email === false || !to || !org) {
      if (!to || !org) await unclaim();
      return { sent: false, reason: prefs.folder_files_email === false ? "opted-out" : "no-recipient" };
    }

    let committeeName: string | null = null;
    if (membership?.committee_id) {
      const { data: c } = await admin.from("committees").select("name").eq("id", membership.committee_id).maybeSingle();
      committeeName = (c?.name as string | undefined) ?? null;
    }

    const link =
      membership?.committee_id
        ? `${await siteUrl()}/orgs/${org.slug}/folders/${membership.committee_id}/${ownerId}${folderId ? `?folder=${folderId}` : ""}`
        : null;

    const mail = folderFilesEmail({
      leadName: leadProfile?.full_name?.trim() || leadProfile?.username || "A committee lead",
      orgName: org.name as string,
      committeeName,
      fileNames: claimed.map((c) => c.file_name as string),
      url: link,
    });

    try {
      await sendEmail({ to, ...mail });
    } catch (e) {
      // Visible in Vercel > Logs. Typical cause: wrong SMTP login or app password.
      console.error("[email] could not send folder notification:", e instanceof Error ? e.message : e);
      await unclaim(); // not sent, so allow a later retry
      return { sent: false, reason: "send-failed" };
    }
    return { sent: true };
  } catch (e) {
    console.error("[email] folder notification failed:", e instanceof Error ? e.message : e);
    return { sent: false, reason: "error" };
  }
}

/* ===================================================== review decisions == */

const DECISION_LABEL: Record<string, string> = {
  approved: "Approved",
  revision_requested: "Revisions requested",
  rejected: "Rejected",
};

/**
 * Emails a member the decision on their submission (all the files they put in their folder are
 * reviewed together). Called by the browser right after a reviewer saves a decision, but like
 * emailFolderUpload it trusts nothing the browser says: it re-reads the decision as the
 * signed-in reviewer, only announces decisions that reviewer saved in the last 15 minutes, and
 * remembers the status it announced (member_file_reviews.email_notified_status), so re-saving the
 * same decision (to tweak a note, say) never sends a second email. Failures never affect the review.
 */
export async function emailReviewDecision(organizationId: string, ownerId: string): Promise<EmailResult> {
  try {
    if (!isEmailConfigured()) return { sent: false, reason: "not-configured" };
    if (!UUID_RE.test(organizationId) || !UUID_RE.test(ownerId)) return { sent: false, reason: "bad-request" };

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { sent: false, reason: "unauthorized" };
    if (user.id === ownerId) return { sent: false, reason: "self" }; // nobody reviews their own work

    const { data: rows } = await supabase
      .from("member_file_reviews")
      .select("file_id, status, feedback, reviewed_by, reviewed_at, email_notified_status")
      .eq("organization_id", organizationId)
      .eq("owner_id", ownerId)
      .eq("reviewed_by", user.id);

    const fresh = (rows ?? []).filter(
      (r) =>
        (r.status as string) in DECISION_LABEL &&
        r.email_notified_status !== r.status &&
        Date.now() - new Date(r.reviewed_at as string).getTime() < RECENT_MS
    );
    if (fresh.length === 0) return { sent: false, reason: "nothing-to-send" };

    // One email per decision: a submission is decided as a whole, so these all share a status.
    const status = fresh[0].status as string;
    const batch = fresh.filter((r) => r.status === status);
    const feedback = ((batch.find((r) => r.feedback)?.feedback as string | null | undefined) ?? "").trim();

    const admin = createAdminClient();
    const { data: claimed } = await admin
      .from("member_file_reviews")
      .update({ email_notified_status: status })
      .eq("organization_id", organizationId)
      .eq("owner_id", ownerId)
      .in("file_id", batch.map((r) => r.file_id as string))
      .or(`email_notified_status.is.null,email_notified_status.neq.${status}`)
      .select("file_id");
    if (!claimed || claimed.length === 0) return { sent: false, reason: "already-sent" };
    const claimedIds = claimed.map((c) => c.file_id as string);
    const unclaim = () =>
      admin.from("member_file_reviews").update({ email_notified_status: null }).in("file_id", claimedIds);

    const [recipients, org, reviewerName, files, membership] = await Promise.all([
      loadRecipients(admin, [ownerId], PREF.fileReviews),
      loadOrg(admin, organizationId),
      loadActorName(admin, user.id),
      admin.from("member_files").select("file_name").in("id", claimedIds),
      admin.from("organization_members").select("committee_id").eq("organization_id", organizationId).eq("user_id", ownerId).maybeSingle(),
    ]);
    const to = recipients[0];
    if (!to || !org) return { sent: false, reason: to ? "no-org" : "opted-out-or-no-address" };

    const names = (files.data ?? []).map((f) => f.file_name as string);
    const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");
    const label = DECISION_LABEL[status];
    const committeeId = (membership.data?.committee_id as string | null | undefined) ?? null;
    // Their own folder, where the files and the reviewer's feedback sit side by side.
    const path = committeeId ? `/orgs/${org.slug}/folders/${committeeId}/${ownerId}` : `/orgs/${org.slug}`;

    const mail = renderEmail({
      subject: `${label}: your submission · ${org.name}`,
      heading: status === "approved" ? "Your submission was approved" : status === "rejected" ? "Your submission was rejected" : "Revisions were requested on your submission",
      orgName: org.name,
      details: [
        { label: "Decision", value: label },
        { label: "Submission", value: shown || "Your files" },
        { label: "Reviewed by", value: reviewerName },
      ],
      ...(feedback ? { quote: { label: "Reviewer notes", text: feedback } } : {}),
      cta: { label: status === "revision_requested" ? "Open your folder" : "View submission", url: await appLink(path) },
      settingsHint: "Reviews of your submissions",
    });

    if (!(await deliver(to.email, mail, "review decision"))) {
      await unclaim(); // not sent, so allow a later retry
      return { sent: false, reason: "send-failed" };
    }
    return { sent: true };
  } catch (e) {
    console.error("[email] review decision failed:", e instanceof Error ? e.message : e);
    return { sent: false, reason: "error" };
  }
}
