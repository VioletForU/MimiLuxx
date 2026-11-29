import { createAdminClient } from "@/lib/supabase/admin";
import { ORG_LEADERSHIP_ROLES } from "@/lib/types/roles";
import { renderEmail } from "./templates";
import {
  PREF,
  appLink,
  dayDiff,
  deliver,
  loadActorName,
  loadOrg,
  loadRecipients,
  prettyDate,
  safely,
  todayIn,
  type EmailResult,
} from "./core";

/**
 * One function per email. Each one:
 *   - is called AFTER the main change has been saved, and never throws (use safely());
 *   - skips the person who did the thing themselves;
 *   - checks the recipient's Settings > Notifications switch;
 *   - claims a database flag before sending, so it can only ever go out once.
 */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/* ====================================================== 1a. task assigned == */

/** Call after a task was created or edited with an assignee. Safe to call repeatedly. */
export async function notifyTaskAssigned(taskId: string, actorId: string): Promise<void> {
  await safely("task assignment", async () => {
    const admin = createAdminClient();
    const { data: t } = await admin
      .from("tasks")
      .select("id, title, due_date, organization_id, assigned_to, assigned_notified_to")
      .eq("id", taskId)
      .maybeSingle();
    const assignee = t?.assigned_to as string | null | undefined;
    if (!t || !assignee || !t.organization_id) return;
    if (t.assigned_notified_to === assignee) return; // already told

    // Claim first: only one request can flip the flag to this assignee.
    const { data: claimed } = await admin
      .from("tasks")
      .update({ assigned_notified_to: assignee })
      .eq("id", taskId)
      .eq("assigned_to", assignee)
      .or(`assigned_notified_to.is.null,assigned_notified_to.neq.${assignee}`)
      .select("id");
    if (!claimed || claimed.length === 0) return;

    // Assigning a task to yourself is not news: mark it handled, send nothing.
    if (assignee === actorId) return;

    const unclaim = () => admin.from("tasks").update({ assigned_notified_to: t.assigned_notified_to ?? null }).eq("id", taskId);
    const [recipients, org, actorName] = await Promise.all([
      loadRecipients(admin, [assignee], PREF.tasks),
      loadOrg(admin, t.organization_id as string),
      loadActorName(admin, actorId),
    ]);
    const to = recipients[0];
    if (!to || !org) return; // opted out or no address: leave it marked, nothing to retry

    const due = typeof t.due_date === "string" ? t.due_date.slice(0, 10) : null;
    const mail = renderEmail({
      subject: `${actorName} assigned you a task · ${org.name}`,
      heading: `${actorName} assigned you a task`,
      orgName: org.name,
      details: [
        { label: "Task", value: str(t.title) },
        ...(due ? [{ label: "Due", value: prettyDate(due) }] : []),
        { label: "Assigned by", value: actorName },
      ],
      // The assignee can see the task but may not be allowed to edit it, so link to the organization's task list.
      cta: { label: "Open task", url: await appLink(`/orgs/${org.slug}/tasks`) },
      settingsHint: "Task updates",
    });
    if (!(await deliver(to.email, mail, "task assignment"))) await unclaim();
  });
}

/* =================================================== 1b. deadline reminders == */

export type ReminderSummary = { checked: number; dueSoon: number; overdue: number; failed: number };

/**
 * Run by the daily cron (app/api/cron/task-deadlines). For every open task with a deadline:
 *   due today or tomorrow  -> one "due soon" email   (tasks.due_soon_notified_at)
 *   past its due date      -> one "overdue" email    (tasks.overdue_notified_at)
 * Each threshold fires once per due date; changing the due date resets both flags
 * (019_email_triggers.sql), so re-running the job never repeats an email.
 * Goes to the assignee, or to the task's owner when nobody is assigned.
 */
export async function sendTaskDeadlineReminders(limit = 500): Promise<ReminderSummary> {
  const summary: ReminderSummary = { checked: 0, dueSoon: 0, overdue: 0, failed: 0 };
  const admin = createAdminClient();

  // +2 days of margin so people far ahead of UTC are never missed; the exact day is decided per person below.
  const horizon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const { data: tasks, error } = await admin
    .from("tasks")
    .select("id, title, due_date, status, user_id, assigned_to, organization_id, due_soon_notified_at, overdue_notified_at")
    .not("due_date", "is", null)
    .neq("status", "done")
    .lte("due_date", horizon)
    .or("due_soon_notified_at.is.null,overdue_notified_at.is.null")
    .order("due_date", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  if (!tasks || tasks.length === 0) return summary;

  const rows = tasks as Row[];
  const recipients = await loadRecipients(
    admin,
    rows.map((t) => (t.assigned_to as string | null) ?? (t.user_id as string)),
    PREF.tasks
  );
  const byUser = new Map(recipients.map((r) => [r.userId, r]));

  const orgIds = Array.from(new Set(rows.map((t) => t.organization_id as string | null).filter((x): x is string => !!x)));
  const orgs = new Map<string, { name: string; slug: string }>();
  if (orgIds.length > 0) {
    const { data } = await admin.from("organizations").select("id, name, slug").in("id", orgIds);
    for (const o of data ?? []) orgs.set(o.id as string, { name: o.name as string, slug: o.slug as string });
  }

  const now = new Date();
  for (const t of rows) {
    summary.checked++;
    const to = byUser.get(((t.assigned_to as string | null) ?? (t.user_id as string)) as string);
    if (!to) continue; // opted out, or no email address

    const due = str(t.due_date).slice(0, 10);
    const diff = dayDiff(todayIn(to.timeZone, now), due);
    const kind: "due_soon" | "overdue" | null = diff < 0 ? "overdue" : diff <= 1 ? "due_soon" : null;
    if (!kind) continue;
    const column = kind === "overdue" ? "overdue_notified_at" : "due_soon_notified_at";
    if (t[column]) continue;

    // Claim: only matches while the flag is empty and the deadline is still the one we looked at.
    const stamp = now.toISOString();
    const { data: claimed } = await admin
      .from("tasks")
      .update(kind === "overdue" ? { overdue_notified_at: stamp, due_soon_notified_at: t.due_soon_notified_at ?? stamp } : { due_soon_notified_at: stamp })
      .eq("id", t.id as string)
      .eq("due_date", t.due_date as string)
      .neq("status", "done")
      .is(column, null)
      .select("id");
    if (!claimed || claimed.length === 0) continue;

    const org = t.organization_id ? orgs.get(t.organization_id as string) : undefined;
    const orgName = org?.name ?? (t.organization_id ? "Your organization" : "Personal task");
    // Org tasks: the list every member can open. Personal tasks: their own edit page.
    const path = org ? `/orgs/${org.slug}/tasks` : `/tasks/${t.id as string}/edit`;
    const when = diff === 0 ? "due today" : diff === 1 ? "due tomorrow" : `${-diff} day${diff === -1 ? "" : "s"} overdue`;
    const mail = renderEmail({
      subject: kind === "overdue" ? `Overdue: ${str(t.title)}` : `${diff === 0 ? "Due today" : "Due tomorrow"}: ${str(t.title)}`,
      heading: kind === "overdue" ? "A task is overdue" : "A task is due soon",
      orgName,
      intro: `“${str(t.title)}” is ${when}.`,
      details: [
        { label: "Task", value: str(t.title) },
        { label: "Due", value: prettyDate(due) },
      ],
      cta: { label: "Open task", url: await appLink(path) },
      settingsHint: "Task updates",
    });

    if (await deliver(to.email, mail, `${kind} reminder`)) {
      summary[kind === "overdue" ? "overdue" : "dueSoon"]++;
    } else {
      summary.failed++;
      // Not sent, so release the flag and let tomorrow's run try again.
      await admin
        .from("tasks")
        .update(kind === "overdue" ? { overdue_notified_at: null, due_soon_notified_at: t.due_soon_notified_at ?? null } : { due_soon_notified_at: null })
        .eq("id", t.id as string);
    }
  }
  return summary;
}

/* ============================================ 3a. invites (link and "added") == */

/**
 * Emails a /join/[token] link. Invitations are transactional (the inviter chose this
 * person, and the address often has no account yet), so no Settings switch applies.
 */
export async function emailInviteLink(opts: {
  organizationId: string;
  token: string;
  to: string;
  role: string;
  committeeId: string | null;
  invitedBy: string;
  expiresAt: string | null;
}): Promise<EmailResult> {
  const admin = createAdminClient();
  const [org, inviter, committee] = await Promise.all([
    loadOrg(admin, opts.organizationId),
    loadActorName(admin, opts.invitedBy),
    opts.committeeId ? admin.from("committees").select("name").eq("id", opts.committeeId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!org) return { sent: false, reason: "no-org" };

  const committeeName = (committee.data as { name?: string } | null)?.name;
  const mail = renderEmail({
    subject: `${inviter} invited you to join ${org.name} on MimiLuxx`,
    heading: `You're invited to join ${org.name}`,
    orgName: org.name,
    intro: `${inviter} invited you to join. Open the link, sign in or create an account, and you're in.`,
    details: [
      { label: "Role", value: opts.role },
      ...(committeeName ? [{ label: "Committee", value: committeeName }] : []),
      ...(opts.expiresAt ? [{ label: "Link expires", value: prettyDate(opts.expiresAt.slice(0, 10)) }] : []),
    ],
    cta: { label: "Join organization", url: await appLink(`/join/${opts.token}`) },
  });
  return (await deliver(opts.to, mail, "invite link")) ? { sent: true } : { sent: false, reason: "send-failed" };
}

/* ======================================== 3b. role and committee changes == */

export type OrgChange =
  | { type: "role"; role: string }
  | { type: "committee_added"; committeeId: string }
  | { type: "committee_head"; committeeId: string }
  | { type: "added_to_org"; role: string };

/** The roles that count as a promotion worth an email (anything that isn't a plain Member). */
export const isLeadershipRole = (role: string) => (ORG_LEADERSHIP_ROLES as string[]).includes(role);

/**
 * Tell a member about a change someone else made to them. Callers compare before/after and
 * only call this for a real change, so repeating the same save sends nothing.
 */
export async function notifyOrgChange(opts: { organizationId: string; targetUserId: string; actorId: string; change: OrgChange }): Promise<void> {
  await safely("role/committee change", async () => {
    if (opts.targetUserId === opts.actorId) return; // never email people about what they did themselves
    const admin = createAdminClient();
    const [recipients, org, actorName] = await Promise.all([
      loadRecipients(admin, [opts.targetUserId], PREF.orgUpdates),
      loadOrg(admin, opts.organizationId),
      loadActorName(admin, opts.actorId),
    ]);
    const to = recipients[0];
    if (!to || !org) return;

    let committeeName = "";
    if (opts.change.type === "committee_added" || opts.change.type === "committee_head") {
      const { data } = await admin.from("committees").select("name").eq("id", opts.change.committeeId).maybeSingle();
      committeeName = (data?.name as string | undefined) ?? "a committee";
    }

    const c = opts.change;
    const heading =
      c.type === "role"
        ? `You are now ${c.role} of ${org.name}`
        : c.type === "committee_head"
          ? `You are now the head of ${committeeName}`
          : c.type === "committee_added"
            ? `You were added to ${committeeName}`
            : `You were added to ${org.name}`;

    const mail = renderEmail({
      subject: `${heading} · ${org.name}`,
      heading,
      orgName: org.name,
      intro: `${actorName} made this change.`,
      details: [
        { label: "Organization", value: org.name },
        ...(c.type === "role" || c.type === "added_to_org" ? [{ label: "Role", value: c.role }] : []),
        ...(committeeName ? [{ label: "Committee", value: committeeName }] : []),
        { label: "Changed by", value: actorName },
      ],
      cta: {
        label: c.type === "role" || c.type === "added_to_org" ? "Open organization" : "View committees",
        url: await appLink(c.type === "role" || c.type === "added_to_org" ? `/orgs/${org.slug}` : `/orgs/${org.slug}/committees`),
      },
      settingsHint: "Organization updates",
    });
    await deliver(to.email, mail, "role/committee change");
  });
}

/* =========================================== 4. important announcements == */

const IMPORTANT = ["critical", "high"];
const BATCH = 100; // recipients looked up and mailed per round
const BUDGET_MS = 20_000; // stop starting new rounds after this; the cron sweep finishes the rest
const STALE_MS = 5 * 60_000; // a started-but-unfinished send may be resumed after this long

/**
 * Emails an announcement's audience, once per person. Safe to call after create, edit and
 * publish, and from the cron sweep. It only sends when the announcement is published, switched
 * on, live now, and either
 *   - scope org / committees with critical or high priority, or
 *   - scope app (everyone) with "email everybody" ticked by the Admin who posted it.
 *
 * Audience = exactly who can read it under 014_announcement_scopes.sql:
 *   app .......... every user (only when email_everyone is on)
 *   org .......... every member of the organization
 *   committees ... members of the chosen committees + that organization's leadership
 *
 * Big audiences are sent in rounds. announcements.email_sent_to remembers who already got it, and
 * email_done_at is set when the last person has; if the time budget runs out the cron sweep
 * resumes where it stopped, so nobody is emailed twice.
 */
export async function emailAnnouncement(announcementId: string): Promise<void> {
  await safely(
    "announcement",
    async () => {
      const admin = createAdminClient();
      const { data: a } = await admin
        .from("announcements")
        .select(
          "id, title, body, scope, organization_id, priority, enabled, is_draft, starts_at, expires_at, created_by, email_everyone, email_notified_at, email_sent_to, email_done_at"
        )
        .eq("id", announcementId)
        .maybeSingle();
      if (!a || a.email_done_at) return;

      const everyone = a.scope === "app";
      if (a.is_draft || !a.enabled) return;
      if (everyone ? !a.email_everyone : !(a.scope === "org" || a.scope === "committees") || !IMPORTANT.includes(a.priority as string)) return;
      const now = Date.now();
      if (a.starts_at && Date.parse(a.starts_at as string) > now) return; // the cron sweep sends it when it goes live
      if (a.expires_at && Date.parse(a.expires_at as string) <= now) return;

      // Claim it. A first send claims "never started"; a resume takes over a send that stalled.
      const startedAt = (a.email_notified_at as string | null) ?? null;
      if (startedAt && now - Date.parse(startedAt) < STALE_MS) return; // another run is working on it
      const stamp = new Date().toISOString();
      let claim = admin.from("announcements").update({ email_notified_at: stamp }).eq("id", announcementId).is("email_done_at", null);
      claim = startedAt ? claim.eq("email_notified_at", startedAt) : claim.is("email_notified_at", null);
      const { data: claimed } = await claim.select("id");
      if (!claimed || claimed.length === 0) return;
      const release = () => admin.from("announcements").update({ email_notified_at: startedAt }).eq("id", announcementId);

      // ---- who is it for
      const orgId = (a.organization_id as string | null) ?? null;
      const ids = new Set<string>();
      let audience = "Everyone in the app";
      if (everyone) {
        for (let from = 0; ; from += 1000) {
          const { data } = await admin.from("profiles").select("id").order("id").range(from, from + 999);
          for (const p of data ?? []) ids.add(p.id as string);
          if (!data || data.length < 1000) break;
        }
      } else if (a.scope === "org") {
        audience = "Everyone in the organization";
        const { data } = await admin.from("organization_members").select("user_id").eq("organization_id", orgId as string);
        for (const m of data ?? []) ids.add(m.user_id as string);
      } else {
        audience = "Selected committees";
        const { data: targets } = await admin.from("announcement_committees").select("committee_id").eq("announcement_id", announcementId);
        const committeeIds = (targets ?? []).map((t) => t.committee_id as string);
        if (committeeIds.length > 0) {
          const [viaMemberships, viaColumn, committees] = await Promise.all([
            admin.from("committee_memberships").select("user_id").in("committee_id", committeeIds),
            admin.from("organization_members").select("user_id").eq("organization_id", orgId as string).in("committee_id", committeeIds),
            admin.from("committees").select("name").in("id", committeeIds),
          ]);
          for (const m of viaMemberships.data ?? []) ids.add(m.user_id as string);
          for (const m of viaColumn.data ?? []) ids.add(m.user_id as string);
          audience = (committees.data ?? []).map((c) => c.name as string).join(", ") || audience;
        }
        const { data: leaders } = await admin
          .from("organization_members")
          .select("user_id")
          .eq("organization_id", orgId as string)
          .in("role", ORG_LEADERSHIP_ROLES as string[]);
        for (const m of leaders ?? []) ids.add(m.user_id as string);
      }
      if (a.created_by) ids.delete(a.created_by as string); // the author knows
      const alreadySent = new Set((a.email_sent_to as string[] | null) ?? []);
      const todo = Array.from(ids).filter((id) => !alreadySent.has(id));

      const org = orgId ? await loadOrg(admin, orgId) : null;
      const orgName = org?.name ?? "MimiLuxx";
      const authorName = await loadActorName(admin, a.created_by as string | null);
      const critical = a.priority === "critical";
      const url = await appLink("/announcements");

      const started = Date.now();
      const sentNow: string[] = [];
      let attempted = 0;
      let cursor = 0;
      for (; cursor < todo.length && Date.now() - started < BUDGET_MS; cursor += BATCH) {
        const batch = todo.slice(cursor, cursor + BATCH);
        const recipients = await loadRecipients(admin, batch, PREF.announcements); // drops opted-out people
        attempted += recipients.length;
        for (let i = 0; i < recipients.length; i += 10) {
          const results = await Promise.all(
            recipients.slice(i, i + 10).map(async (r) => {
              const ok = await deliver(
                r.email,
                renderEmail({
                  subject: `${critical ? "Critical" : "Important"}: ${str(a.title)} · ${orgName}`,
                  heading: `${critical ? "Critical announcement" : "Important announcement"} from ${orgName}`,
                  orgName,
                  details: [
                    { label: "Title", value: str(a.title) },
                    { label: "For", value: audience },
                    { label: "Posted by", value: authorName },
                  ],
                  quote: { label: "Announcement", text: str(a.body) },
                  cta: { label: "Read announcement", url },
                  settingsHint: "Important announcements",
                }),
                "announcement"
              );
              return ok ? r.userId : null;
            })
          );
          for (const id of results) if (id) sentNow.push(id);
        }
        // Opted-out people count as "handled" so a resume doesn't look them up again.
        const optedOut = batch.filter((id) => !recipients.some((r) => r.userId === id));
        sentNow.push(...optedOut);
      }

      const finished = cursor >= todo.length;
      if (attempted > 0 && sentNow.length === 0 && alreadySent.size === 0) {
        await release(); // nobody got it (mail server down?): allow a clean retry
        return;
      }
      await admin
        .from("announcements")
        .update({
          email_sent_to: Array.from(new Set([...alreadySent, ...sentNow])),
          ...(finished ? { email_done_at: new Date().toISOString() } : {}),
        })
        .eq("id", announcementId);
    },
    28_000
  );
}

/**
 * Cron sweep: announcements that are due but not (fully) emailed yet:
 * scheduled ones that have gone live, sends that stopped part-way, and sends that failed.
 */
export async function sweepScheduledAnnouncements(limit = 10): Promise<number> {
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();
  const staleIso = new Date(Date.now() - STALE_MS).toISOString();
  const { data } = await admin
    .from("announcements")
    .select("id")
    .is("email_done_at", null)
    .eq("is_draft", false)
    .eq("enabled", true)
    .or("and(scope.in.(org,committees),priority.in.(critical,high)),and(scope.eq.app,email_everyone.eq.true)")
    .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .or(`email_notified_at.is.null,email_notified_at.lt.${staleIso}`)
    .limit(limit);
  for (const a of data ?? []) await emailAnnouncement(a.id as string);
  return data?.length ?? 0;
}

/* ================================================= 5. proposal sign-offs == */

const STAGE_LABEL: Record<string, string> = { approved: "Approved", rejected: "Rejected", revision_requested: "Revisions requested" };

/**
 * Call after a proposal is submitted AND after every approve/reject. It looks at where the
 * proposal stands now and sends whatever is new:
 *   still pending ... the approvers of the stage that is now active (once per stage)
 *   approved / rejected / revision_requested ... the author (once per decision; a resubmission
 *     clears the flag, so a second round of revisions emails again)
 * Approvers are everyone whose profile role matches the stage (the same rule the
 * approve/reject endpoint enforces), minus whoever just acted.
 */
export async function notifyProposalProgress(proposalId: string, actorId: string): Promise<void> {
  await safely("proposal", async () => {
    const admin = createAdminClient();
    const { data: p } = await admin
      .from("proposals")
      .select("id, title, description, submitted_by, status, decision_emailed_status, revision_count")
      .eq("id", proposalId)
      .maybeSingle();
    if (!p) return;
    const { data: stages } = await admin
      .from("approval_stages")
      .select("id, stage_order, approver_role, status, approved_by, rejection_reason, email_notified_at")
      .eq("proposal_id", proposalId)
      .order("stage_order", { ascending: true });
    const sorted = (stages ?? []) as Row[];
    const url = await appLink(`/proposals/${proposalId}`);
    const submitter = await loadActorName(admin, p.submitted_by as string);
    const revised = ((p.revision_count as number | null) ?? 0) > 0;

    if (p.status === "pending") {
      const stage = sorted.find((s) => s.status === "pending");
      if (!stage || stage.email_notified_at) return;
      const { data: claimed } = await admin
        .from("approval_stages")
        .update({ email_notified_at: new Date().toISOString() })
        .eq("id", stage.id as string)
        .is("email_notified_at", null)
        .select("id");
      if (!claimed || claimed.length === 0) return;

      const { data: holders } = await admin.from("profiles").select("id").eq("role", stage.approver_role as string);
      const ids = (holders ?? []).map((h) => h.id as string).filter((id) => id !== actorId && id !== p.submitted_by);
      const recipients = await loadRecipients(admin, ids, PREF.proposals);
      if (recipients.length === 0) return;

      let sent = 0;
      for (let i = 0; i < recipients.length; i += 10) {
        const results = await Promise.all(
          recipients.slice(i, i + 10).map((r) =>
            deliver(
              r.email,
              renderEmail({
                subject: `${revised ? "Revised proposal" : "Proposal"} waiting for your review: ${str(p.title)}`,
                heading: revised ? "A revised proposal needs your review" : "A proposal needs your review",
                orgName: "Proposals",
                details: [
                  { label: "Proposal", value: str(p.title) },
                  { label: "Submitted by", value: submitter },
                  { label: "Your step", value: `${str(stage.approver_role)} sign-off (step ${stage.stage_order as number} of ${sorted.length})` },
                ],
                ...(p.description ? { quote: { label: "Description", text: str(p.description) } } : {}),
                cta: { label: "Review proposal", url },
                settingsHint: "Proposals and approvals",
              }),
              "proposal review request"
            )
          )
        );
        sent += results.filter(Boolean).length;
      }
      if (sent === 0) await admin.from("approval_stages").update({ email_notified_at: null }).eq("id", stage.id as string);
      return;
    }

    if (p.status !== "approved" && p.status !== "rejected" && p.status !== "revision_requested") return;
    const status = p.status as string;
    if (p.decision_emailed_status === status) return;
    const { data: claimed } = await admin
      .from("proposals")
      .update({ decision_emailed_status: status })
      .eq("id", proposalId)
      .or(`decision_emailed_status.is.null,decision_emailed_status.neq.${status}`)
      .select("id");
    if (!claimed || claimed.length === 0) return;
    if (p.submitted_by === actorId) return; // deciding your own proposal is not news

    const decided = status === "approved" ? [...sorted].reverse().find((s) => s.status === "approved") : sorted.find((s) => s.status === status);
    const [recipients, reviewer] = await Promise.all([
      loadRecipients(admin, [p.submitted_by as string], PREF.proposals),
      loadActorName(admin, (decided?.approved_by as string | null) ?? actorId),
    ]);
    const to = recipients[0];
    if (!to) return;

    const asked = status === "revision_requested";
    const reason = status === "approved" ? "" : str(decided?.rejection_reason);
    const mail = renderEmail({
      subject: asked ? `Changes requested on your proposal: ${str(p.title)}` : `Your proposal was ${status}: ${str(p.title)}`,
      heading: asked ? "Changes were requested on your proposal" : `Your proposal was ${status}`,
      ...(asked ? { intro: "Update it and resubmit. Sign-off starts again from the first approver." } : {}),
      orgName: "Proposals",
      details: [
        { label: "Proposal", value: str(p.title) },
        { label: "Decision", value: STAGE_LABEL[status] ?? status },
        { label: status === "approved" ? "Final sign-off by" : "Decided by", value: reviewer },
      ],
      ...(reason ? { quote: { label: asked ? "What to change" : "Reason", text: reason } } : {}),
      cta: { label: asked ? "Revise and resubmit" : "View proposal", url },
      settingsHint: "Proposals and approvals",
    });
    if (!(await deliver(to.email, mail, "proposal decision"))) {
      await admin.from("proposals").update({ decision_emailed_status: p.decision_emailed_status ?? null }).eq("id", proposalId);
    }
  });
}

/* ======================================== 6. meeting transcript drafts ready == */

/**
 * NOT CALLED YET: this repository has no meeting-transcript feature (no table, route or UI),
 * so there is nothing to hook into. Call this once, at the moment a transcript's structured task
 * drafts finish generating and land in the private review queue. Guard it with your own
 * "emailed" flag on the transcript row (claim it before calling, like the other triggers).
 *
 * Goes to the committee's head(s); if the transcript has no committee, or the committee has no
 * head, to the organization's President(s). The person who submitted it is excluded.
 */
export async function notifyTranscriptDraftsReady(opts: {
  organizationId: string;
  committeeId: string | null;
  transcriptTitle: string;
  draftCount: number;
  /** App path of the private review queue, e.g. `/orgs/my-org/drafts/<transcriptId>`. */
  reviewPath: string;
  submittedBy: string | null;
}): Promise<void> {
  await safely("transcript drafts", async () => {
    const admin = createAdminClient();
    const ids = new Set<string>();
    if (opts.committeeId) {
      const { data } = await admin.from("committee_memberships").select("user_id").eq("committee_id", opts.committeeId).eq("is_head", true);
      for (const m of data ?? []) ids.add(m.user_id as string);
    }
    if (ids.size === 0) {
      const { data } = await admin.from("organization_members").select("user_id").eq("organization_id", opts.organizationId).eq("role", "President");
      for (const m of data ?? []) ids.add(m.user_id as string);
    }
    if (opts.submittedBy) ids.delete(opts.submittedBy);

    const [recipients, org] = await Promise.all([loadRecipients(admin, Array.from(ids), PREF.transcriptDrafts), loadOrg(admin, opts.organizationId)]);
    if (!org || recipients.length === 0) return;
    const url = await appLink(opts.reviewPath);
    const noun = opts.draftCount === 1 ? "task draft" : "task drafts";
    await Promise.all(
      recipients.map((r) =>
        deliver(
          r.email,
          renderEmail({
            subject: `${opts.draftCount} ${noun} ready for your review · ${org.name}`,
            heading: "Meeting drafts are ready for review",
            orgName: org.name,
            intro: `The tasks from a meeting transcript were drafted. They are only visible to you until you review them.`,
            details: [
              { label: "Transcript", value: opts.transcriptTitle },
              { label: "Drafts", value: `${opts.draftCount} ${noun}` },
            ],
            cta: { label: "Review drafts", url },
            settingsHint: "Meeting drafts",
          }),
          "transcript drafts"
        )
      )
    );
  });
}

