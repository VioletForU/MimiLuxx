"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/** Marks onboarding as finished for the signed-in person (profiles.onboarded_at). */
export async function completeOnboarding(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };

  const { error } = await supabase
    .from("profiles")
    .update({ onboarded_at: new Date().toISOString() })
    .eq("id", user.id)
    .is("onboarded_at", null); // only the first completion counts

  if (error) return { ok: false };
  revalidatePath("/dashboard");
  return { ok: true };
}
