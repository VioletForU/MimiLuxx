import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * True for an account that has not finished onboarding (profiles.onboarded_at is null).
 * Never blocks anyone by accident: if the column doesn't exist yet (022_onboarding.sql
 * not run) or the profile can't be read, this answers false.
 */
export async function needsOnboarding(supabase: Supabase, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("onboarded_at")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return false;
  return (data as { onboarded_at: string | null }).onboarded_at === null;
}
