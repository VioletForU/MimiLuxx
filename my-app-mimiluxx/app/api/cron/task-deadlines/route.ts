import { NextResponse } from "next/server";
import { isEmailConfigured } from "@/lib/email";
import { sendTaskDeadlineReminders, sweepScheduledAnnouncements } from "@/lib/notify/events";

// Vercel Cron calls this once a day (see vercel.json). It also sends announcements that were
// scheduled for later and have now gone live.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  // Vercel sends "Authorization: Bearer <CRON_SECRET>" when the CRON_SECRET env var is set.
  // Without a secret nobody can be trusted to call this, so it stays closed.
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isEmailConfigured()) return NextResponse.json({ skipped: "email-not-configured" });

  try {
    const tasks = await sendTaskDeadlineReminders();
    const announcements = await sweepScheduledAnnouncements();
    return NextResponse.json({ ok: true, tasks, announcements });
  } catch (e) {
    console.error("[cron] task deadlines failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
