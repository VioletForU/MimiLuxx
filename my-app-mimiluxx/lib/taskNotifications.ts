import { createAdminClient } from "@/lib/supabase/admin";
import { isEmailConfigured, sendEmail, taskAssignedEmail, taskReminderEmail } from "@/lib/email";
import { siteUrl } from "@/lib/siteUrl";

/**
 * Emails for task assignments and deadline reminders. Server-only: it uses the service key.
 *
 * The in-app notification is written by the database in the same transaction that creates
 * the task (024_auto_publish_assign_remind.sql), so it never depends on anything here. This
 * file only sends the emails afterwards, and nothing in it ever throws into the caller:
 *
 *   - Every email gets a row in notification_email_log BEFORE it is sent. The row's unique key
 *     is what stops the same email going out twice, even if the request is repeated.
 *   - If sending fails the row is marked 'failed' with the reason, and the error goes to the
 *     server log (Vercel > Logs). The in-app notification is already delivered.
 */

export type EmailTally = { sent: number; failed: number; skipped: number };

export const NO_EMAILS: EmailTally = { sent: 0, failed: 0, skipped: 0 };

type Kind = "task_assigned" | "task_reminder";
type Admin = ReturnType<typeof createAdminClient>;
type Mail = { subject: string; text: string; html: string };

type Group = {
  userId: string;
  /** One dedupe key per task covered by this email. */
  keys: string[];
  build: (url: string | null) => Mail;
};

const CONCURRENCY = 5;

function reason(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 300);
}

async function finish(admin: Admin, kind: Kind, userId: string, keys: string[], status: "sent" | "failed" | "skipped", detail?: string) {
  try {
    const { error } = await admin
      .from("notification_email_log")
      .update({ status, detail: detail ?? null, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("kind", kind)
      .in("dedupe_key", keys);
    if (error) console.error("[email] could not update the email log:", error.code ?? error.message);
  } catch (e) {
    console.error("[email] could not update the email log:", reason(e));
  }
}

/** Runs the groups a few at a time. */
async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

async function deliver(kind: Kind, groups: Group[]): Promise<EmailTally> {
  const tally: EmailTally = { ...NO_EMAILS };
  if (groups.length === 0) return tally;
  const total = groups.length;

  try {
    const admin = createAdminClient();

    // 1. Claim every email in the log. Whatever is already there has been handled before.
    const wanted = groups.flatMap((g) => g.keys.map((k) => ({ user_id: g.userId, kind, dedupe_key: k })));
    const { data: inserted, error: claimError } = await admin
      .from("notification_email_log")
      .upsert(wanted, { onConflict: "user_id,kind,dedupe_key", ignoreDuplicates: true })
      .select("user_id, dedupe_key");
    if (claimError) {
      // Without the log we cannot promise "at most once", so nothing is sent.
      console.error("[email] could not write the email log (is 024_auto_publish_assign_remind.sql applied?):", claimError.code ?? claimError.message);
      tally.failed = total;
      return tally;
    }
    const claimed = new Set((inserted ?? []).map((r) => `${r.user_id}|${r.dedupe_key}`));
    const todo = groups
      .map((g) => ({ ...g, keys: g.keys.filter((k) => claimed.has(`${g.userId}|${k}`)) }))
      .filter((g) => g.keys.length > 0);
    if (todo.length === 0) return tally;

    // 2. No mail server set up: say so in the log instead of failing.
    if (!isEmailConfigured()) {
      console.warn("[email] SMTP is not configured, so task emails were not sent.");
      await inBatches(todo, CONCURRENCY, (g) => finish(admin, kind, g.userId, g.keys, "skipped", "email-not-configured"));
      tally.skipped = todo.length;
      return tally;
    }

    let url: string | null = null;
    try {
      url = `${await siteUrl()}/tasks`;
    } catch {
      /* the email still works without the button */
    }

    // 3. Send.
    await inBatches(todo, CONCURRENCY, async (g) => {
      try {
        const [{ data: profile }, authUser] = await Promise.all([
          admin.from("profiles").select("notif_prefs").eq("id", g.userId).maybeSingle(),
          admin.auth.admin.getUserById(g.userId),
        ]);
        const prefs = (profile?.notif_prefs ?? {}) as Record<string, unknown>;
        if (prefs.task_updates_email === false) {
          await finish(admin, kind, g.userId, g.keys, "skipped", "opted-out");
          tally.skipped++;
          return;
        }
        const to = authUser.data.user?.email;
        if (!to) {
          console.error("[email] task notification not sent: the person has no email address.", g.userId);
          await finish(admin, kind, g.userId, g.keys, "failed", "no-recipient");
          tally.failed++;
          return;
        }
        await sendEmail({ to, ...g.build(url) });
        await finish(admin, kind, g.userId, g.keys, "sent");
        tally.sent++;
      } catch (e) {
        // Visible in Vercel > Logs. Typical cause: wrong SMTP login or app password.
        console.error(`[email] could not send ${kind} email:`, reason(e));
        await finish(admin, kind, g.userId, g.keys, "failed", reason(e));
        tally.failed++;
      }
    });
    return tally;
  } catch (e) {
    console.error(`[email] ${kind} emails failed:`, reason(e));
    return { sent: tally.sent, skipped: tally.skipped, failed: Math.max(tally.failed, total - tally.sent - tally.skipped) };
  }
}

export async function organizationNames(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return out;
  try {
    const { data } = await createAdminClient().from("organizations").select("id, name").in("id", unique);
    for (const o of data ?? []) out.set(o.id as string, o.name as string);
  } catch (e) {
    console.error("[email] could not look up organization names:", reason(e));
  }
  return out;
}

export type AssignmentMail = {
  assigneeId: string;
  taskId: string;
  title: string;
  dueDate: string | null;
  organizationId: string;
};

/** One email per assigned person per organization, listing the tasks they just received. */
export async function emailAssignments(items: AssignmentMail[], assignerName: string): Promise<EmailTally> {
  if (items.length === 0) return { ...NO_EMAILS };
  const names = await organizationNames(items.map((i) => i.organizationId));

  const byPerson = new Map<string, AssignmentMail[]>();
  for (const it of items) {
    const k = `${it.assigneeId}|${it.organizationId}`;
    byPerson.set(k, [...(byPerson.get(k) ?? []), it]);
  }

  const groups: Group[] = Array.from(byPerson.values()).map((list) => ({
    userId: list[0].assigneeId,
    keys: list.map((i) => i.taskId),
    build: (url) =>
      taskAssignedEmail({
        assignerName,
        orgName: names.get(list[0].organizationId) ?? null,
        tasks: list.map((i) => ({ title: i.title, dueDate: i.dueDate })),
        url,
      }),
  }));
  return deliver("task_assigned", groups);
}

export type ReminderMail = {
  userId: string;
  taskId: string;
  title: string;
  dueDate: string;
  organizationId: string | null;
};

/** One email per task. The key includes the due date, so a task whose deadline moved can be reminded again. */
export async function emailReminders(items: ReminderMail[]): Promise<EmailTally> {
  if (items.length === 0) return { ...NO_EMAILS };
  const names = await organizationNames(items.map((i) => i.organizationId ?? ""));

  const groups: Group[] = items.map((i) => ({
    userId: i.userId,
    keys: [`${i.taskId}:${i.dueDate}`],
    build: (url) =>
      taskReminderEmail({
        title: i.title,
        dueDate: i.dueDate,
        orgName: i.organizationId ? names.get(i.organizationId) ?? null : null,
        url,
      }),
  }));
  return deliver("task_reminder", groups);
}
