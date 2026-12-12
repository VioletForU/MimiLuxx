import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/apiGuards";
import { sendOverdueReminders } from "@/lib/proposalReminders";
import { siteUrl } from "@/lib/siteUrl";

/**
 * Called by Vercel Cron (see vercel.json). Vercel sends "Authorization: Bearer <CRON_SECRET>"
 * when the CRON_SECRET environment variable is set, so set it in the Vercel project settings.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return json({ error: "Unauthorized" }, 401);
  }

  const result = await sendOverdueReminders(createAdminClient(), await siteUrl());
  if (!result.ok) return json({ error: result.error }, 500);
  return json(result);
}
