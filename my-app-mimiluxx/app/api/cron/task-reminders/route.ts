import { createHash, timingSafeEqual } from "node:crypto";
import { json } from "@/lib/apiGuards";
import { createAdminClient } from "@/lib/supabase/admin";
import { NO_EMAILS, emailReminders, type EmailTally, type ReminderMail } from "@/lib/taskNotifications";

export const dynamic = "force-dynamic";
// A run can send a few hundred emails.
export const maxDuration = 60;

const BATCH = 200;
const MAX_BATCHES = 5; // at most 1,000 reminders per run; anything left is picked up by the next run

/** Compares two secrets without leaking where they differ. */
function sameSecret(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

type Claimed = {
  task_id: string;
  user_id: string;
  title: string;
  due_date: string;
  organization_id: string | null;
  in_app: boolean;
};

/**
 * Deadline reminders. Call this about once an hour:
 *   GET /api/cron/task-reminders   with   Authorization: Bearer <CRON_SECRET>
 * (Vercel Cron sends that header by itself when CRON_SECRET is set; the repo also ships a
 * GitHub Actions schedule, see .github/workflows/task-reminders.yml.)
 *
 * Every task that is not done and whose deadline is within the next 24 hours gets ONE
 * reminder, in-app and by email. Tasks without a deadline never do. Running it more often,
 * or twice at once, never sends a reminder twice.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "Reminders are not configured (CRON_SECRET is missing)." }, 503);

  const given = request.headers.get("authorization") ?? "";
  if (!sameSecret(given, `Bearer ${secret}`)) return json({ error: "Unauthorized" }, 401);

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return json({ error: "Reminders are not configured (SUPABASE_SERVICE_ROLE_KEY is missing)." }, 503);
  }

  const claimed: Claimed[] = [];
  for (let i = 0; i < MAX_BATCHES; i++) {
    const { data, error } = await admin.rpc("claim_task_reminders", { p_limit: BATCH });
    if (error) {
      console.error("[reminders] claim failed:", error.code ?? error.message);
      // Whatever was claimed before the failure still gets its emails below.
      if (claimed.length === 0) {
        const notSetUp = error.code === "PGRST202";
        return json(
          { error: notSetUp ? "Run supabase/migrations/024_auto_publish_assign_remind.sql." : "Could not check reminders." },
          500
        );
      }
      break;
    }
    const rows = (data ?? []) as Claimed[];
    claimed.push(...rows);
    if (rows.length < BATCH) break;
  }

  const items: ReminderMail[] = claimed.map((c) => ({
    userId: c.user_id,
    taskId: c.task_id,
    title: c.title,
    dueDate: c.due_date,
    organizationId: c.organization_id,
  }));

  let emails: EmailTally = { ...NO_EMAILS };
  try {
    emails = await emailReminders(items);
  } catch (e) {
    console.error("[reminders] emails failed:", e instanceof Error ? e.message : e);
    emails = { sent: 0, skipped: 0, failed: items.length };
  }

  return json({
    reminded: claimed.length,
    notified_in_app: claimed.filter((c) => c.in_app).length,
    emails,
  });
}
