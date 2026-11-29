import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/siteUrl";
import { isEmailConfigured, sendEmail } from "@/lib/email";

/**
 * Shared plumbing for every notification email. Server-only: it uses the service-role
 * client, so never import it from a "use client" file.
 *
 * The rules every trigger follows (same as emailFolderUpload in app/actions/notify.ts):
 *   1. Email is optional. Not configured => skip silently, in-app features keep working.
 *   2. Never throw into the caller. A failed email is logged and swallowed (safely()).
 *   3. Respect Settings > Notifications: `${row}_email === false` means opted out
 *      (a missing key means ON, exactly like the settings screen's defaults).
 *   4. Never email people about what they did themselves.
 *   5. Claim a "sent" flag in the database BEFORE sending; clear it if the send fails.
 */

export type EmailResult = { sent: boolean; reason?: string };

/** Rows of Settings > Notifications. The stored key is `${row}_email`. */
export const PREF = {
  tasks: "task_updates", // assigned to you, due soon, overdue (existing row)
  fileReviews: "file_reviews",
  orgUpdates: "org_updates", // role and committee changes
  announcements: "important_announcements",
  proposals: "proposals",
  transcriptDrafts: "transcript_drafts",
} as const;
export type PrefRow = (typeof PREF)[keyof typeof PREF];

export type Recipient = {
  userId: string;
  email: string;
  name: string;
  timeZone: string | null;
  prefs: Record<string, boolean>;
};

export type Admin = ReturnType<typeof createAdminClient>;

export const MAX_RECIPIENTS = 300;

export function emailOn(prefs: Record<string, boolean>, row: PrefRow): boolean {
  return prefs[`${row}_email`] !== false;
}

/** Absolute link into the app. NEXT_PUBLIC_SITE_URL in production, the request's host otherwise. */
export async function appLink(path: string): Promise<string> {
  return `${await siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

export function personName(p: { full_name?: string | null; username?: string | null } | null | undefined, fallback = "Someone") {
  return p?.full_name?.trim() || p?.username?.trim() || fallback;
}

/**
 * Runs one notification step. Failures (and a hung mail server) are logged and swallowed
 * so the mutation that triggered the email is never rolled back or slowed down for long.
 */
export async function safely(label: string, fn: () => Promise<unknown>, timeoutMs = 8000): Promise<void> {
  try {
    if (!isEmailConfigured()) return;
    await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs)),
    ]);
  } catch (e) {
    // Visible in Vercel > Logs.
    console.error(`[email] ${label} failed:`, e instanceof Error ? e.message : e);
  }
}

/**
 * Looks up deliverable recipients: their sign-in email (auth), name, time zone and prefs.
 * Pass `row` to drop everyone who switched that email off. People without an email are dropped.
 */
export async function loadRecipients(admin: Admin, userIds: string[], row: PrefRow | null): Promise<Recipient[]> {
  const ids = Array.from(new Set(userIds)).slice(0, MAX_RECIPIENTS);
  if (ids.length === 0) return [];

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name, username, time_zone, notif_prefs")
    .in("id", ids);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const out: Recipient[] = [];
  for (let i = 0; i < ids.length; i += 8) {
    const chunk = ids.slice(i, i + 8);
    const found = await Promise.all(
      chunk.map(async (id) => {
        const p = byId.get(id);
        const prefs = (p?.notif_prefs ?? {}) as Record<string, boolean>;
        if (row && !emailOn(prefs, row)) return null;
        const { data } = await admin.auth.admin.getUserById(id);
        const email = data.user?.email;
        if (!email) return null;
        return {
          userId: id,
          email,
          name: personName(p as { full_name?: string | null; username?: string | null } | undefined, email.split("@")[0]),
          timeZone: (p?.time_zone as string | null | undefined) ?? null,
          prefs,
        } satisfies Recipient;
      })
    );
    for (const r of found) if (r) out.push(r);
  }
  return out;
}

/** Sends one email, logging (never throwing) on failure. Returns whether it went out. */
export async function deliver(to: string, mail: { subject: string; text: string; html: string }, label: string): Promise<boolean> {
  try {
    await sendEmail({ to, ...mail });
    return true;
  } catch (e) {
    console.error(`[email] could not send ${label}:`, e instanceof Error ? e.message : e);
    return false;
  }
}

/** Organization name + slug, or null. */
export async function loadOrg(admin: Admin, organizationId: string) {
  const { data } = await admin.from("organizations").select("name, slug").eq("id", organizationId).maybeSingle();
  return data ? { name: data.name as string, slug: data.slug as string } : null;
}

export async function loadActorName(admin: Admin, userId: string | null | undefined): Promise<string> {
  if (!userId) return "Someone";
  const { data } = await admin.from("profiles").select("full_name, username").eq("id", userId).maybeSingle();
  return personName(data as { full_name?: string | null; username?: string | null } | null);
}

/** Today's date (YYYY-MM-DD) in a time zone; falls back to UTC for a missing or invalid one. */
export function todayIn(timeZone: string | null, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Calendar-day difference between two YYYY-MM-DD strings (b - a). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function prettyDate(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
