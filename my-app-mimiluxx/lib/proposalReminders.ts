import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeHtml, isEmailConfigured, sendEmail } from "@/lib/email";

type SweepRow = {
  user_id: string;
  proposal_id: string;
  proposal_title: string;
  approver_role: string;
  waiting: string;
  is_backup: boolean;
};

export type ReminderResult = { ok: true; reminded: number; emailed: number } | { ok: false; error: string };

/**
 * Runs proposal_overdue_sweep() (021_proposal_workflow.sql), which finds stages past their
 * time limit, respects "repeat hours", and writes the in-app notifications. Then emails the
 * same people when SMTP is set up and they haven't turned approval emails off.
 *
 * `client` decides who is asking: the cron route passes the service-role client; "Run check
 * now" passes the signed-in user's client (the function itself checks they may run it).
 */
export async function sendOverdueReminders(client: SupabaseClient, baseUrl: string): Promise<ReminderResult> {
  const { data, error } = await client.rpc("proposal_overdue_sweep");
  if (error) {
    return {
      ok: false,
      error:
        error.code === "PGRST202"
          ? "Run supabase/migrations/021_proposal_workflow.sql first."
          : error.code === "42501"
            ? error.message
            : "Could not run the overdue check.",
    };
  }

  const rows = (data ?? []) as SweepRow[];
  if (rows.length === 0 || !isEmailConfigured()) return { ok: true, reminded: rows.length, emailed: 0 };

  let emailed = 0;
  const admin = createAdminClient();
  for (const r of rows) {
    try {
      const [{ data: profile }, authUser] = await Promise.all([
        admin.from("profiles").select("notif_prefs").eq("id", r.user_id).maybeSingle(),
        admin.auth.admin.getUserById(r.user_id),
      ]);
      const prefs = (profile?.notif_prefs ?? {}) as Record<string, boolean>;
      const to = authUser.data.user?.email;
      if (!to || prefs.approvals_email === false) continue;

      const link = `${baseUrl}/proposals/${r.proposal_id}`;
      const title = escapeHtml(r.proposal_title);
      const lead = r.is_backup
        ? `"${r.proposal_title}" is overdue for the ${r.approver_role}. As their backup, you can now approve or reject it.`
        : `"${r.proposal_title}" is past its time limit and still waiting for your sign-off.`;
      await sendEmail({
        to,
        subject: r.is_backup ? `Overdue proposal you can sign off: ${r.proposal_title}` : `Overdue: ${r.proposal_title} needs your sign-off`,
        text: `${lead}\n\nOpen it: ${link}`,
        html: `<p>${escapeHtml(lead).replace(escapeHtml(`"${r.proposal_title}"`), `<strong>${title}</strong>`)}</p><p><a href="${escapeHtml(link)}">Open the proposal</a></p>`,
      });
      emailed++;
    } catch (e) {
      console.error("[email] overdue reminder failed:", e instanceof Error ? e.message : e);
    }
  }
  return { ok: true, reminded: rows.length, emailed };
}
