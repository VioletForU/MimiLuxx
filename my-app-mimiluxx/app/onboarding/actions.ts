"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isTourId } from "@/lib/tours";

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

/** Remembers that the signed-in person finished or skipped one feature tour (profiles.tours_seen). */
export async function markTourSeen(id: string): Promise<{ ok: boolean }> {
  if (!isTourId(id)) return { ok: false };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };

  const { data, error } = await supabase.from("profiles").select("tours_seen").eq("id", user.id).maybeSingle();
  if (error || !data) return { ok: false }; // column missing until 023_feature_tours.sql is run

  const seen = ((data as { tours_seen: string[] | null }).tours_seen ?? []) as string[];
  if (seen.includes(id)) return { ok: true };

  const { error: updateError } = await supabase
    .from("profiles")
    .update({ tours_seen: [...seen, id] })
    .eq("id", user.id);
  return { ok: !updateError };
}
