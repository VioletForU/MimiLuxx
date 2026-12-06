"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type JoinState = { error: string | null };

/** Joins the signed-in person through an invite link, then opens the organization. */
export async function joinWithLink(_prev: JoinState, formData: FormData): Promise<JoinState> {
  const token = String(formData.get("token") ?? "");
  if (!/^[A-Za-z0-9]{16,128}$/.test(token)) return { error: "This invite link isn't valid." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/join/${token}`)}`);

  const { data: slug, error } = await supabase.rpc("redeem_invite_link", { p_token: token });
  if (error || !slug) {
    return {
      error: /redeem_invite_link|schema cache/.test(error?.message ?? "")
        ? "Invite links aren't set up yet. Ask an admin to run 015_org_hub.sql."
        : error?.message ?? "Could not join. Try again.",
    };
  }
  redirect(`/orgs/${slug as string}`);
}
