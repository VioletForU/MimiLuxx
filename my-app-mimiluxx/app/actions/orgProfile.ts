"use server";

import { revalidatePath } from "next/cache";
import { UUID_RE, requireOrgManager } from "@/lib/orgAuth";
import { isHexColor } from "@/lib/orgTheme";
import { ORG_ASSETS_BUCKET } from "@/lib/orgAssets";
import type { OrgActionResult } from "@/lib/types/admin";

/** Profile, quick links and deadlines. President, Adviser (Coordinator) or Admin only. */

const MAX_LINKS = 12;
const MAX_DEADLINES = 30;

function fail(e: unknown): OrgActionResult {
  return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
}

function refresh() {
  revalidatePath("/orgs/[slug]", "layout");
}

/** Only images this organization uploaded to its own folder of the public bucket are accepted. */
function ownAssetPath(organizationId: string, url: string | null): string | null {
  if (!url) return null;
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  const prefix = `${base}/storage/v1/object/public/${ORG_ASSETS_BUCKET}/${organizationId}/`;
  if (!base || !url.startsWith(prefix)) throw new Error("That image didn't come from this organization's uploads.");
  const rest = url.slice(prefix.length);
  if (!rest || rest.includes("/") || rest.includes("..")) throw new Error("Invalid image address.");
  return `${organizationId}/${rest}`;
}

export async function updateOrgProfile(
  organizationId: string,
  input: {
    name: string;
    description: string;
    accentColor: string | null;
    logoUrl: string | null;
    bannerUrl: string | null;
  }
): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireOrgManager(organizationId);
    const name = input.name.trim();
    const description = input.description.trim();
    if (name.length < 2 || name.length > 80) throw new Error("The name must be 2 to 80 characters.");
    if (description.length > 600) throw new Error("Keep the description under 600 characters.");
    if (input.accentColor !== null && !isHexColor(input.accentColor)) throw new Error("Pick a valid color.");
    const logoPath = ownAssetPath(organizationId, input.logoUrl);
    const bannerPath = ownAssetPath(organizationId, input.bannerUrl);

    const { data: before } = await supabase
      .from("organizations")
      .select("logo_url, banner_url")
      .eq("id", organizationId)
      .maybeSingle();

    const { data, error } = await supabase
      .from("organizations")
      .update({
        name,
        description: description || null,
        accent_color: input.accentColor ? input.accentColor.toUpperCase() : null,
        logo_url: input.logoUrl,
        banner_url: input.bannerUrl,
      })
      .eq("id", organizationId)
      .select("id");
    if (error) {
      throw new Error(
        /accent_color|banner_url|logo_url|description|schema cache/.test(error.message)
          ? "The organization profile isn't set up yet. Run supabase/migrations/015_org_hub.sql."
          : error.message
      );
    }
    if (!data || data.length === 0) throw new Error("You can't edit this organization.");

    // Best effort: delete the files that were replaced or cleared, so uploads don't pile up.
    const stale: string[] = [];
    for (const [oldUrl, keep] of [
      [before?.logo_url as string | null | undefined, logoPath],
      [before?.banner_url as string | null | undefined, bannerPath],
    ] as const) {
      if (!oldUrl) continue;
      const marker = `/${ORG_ASSETS_BUCKET}/`;
      const at = oldUrl.indexOf(marker);
      if (at === -1) continue;
      const oldPath = oldUrl.slice(at + marker.length);
      if (oldPath.startsWith(`${organizationId}/`) && oldPath !== keep) stale.push(oldPath);
    }
    if (stale.length) await supabase.storage.from(ORG_ASSETS_BUCKET).remove(stale);

    refresh();
    return { ok: true, message: "Organization profile saved." };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------ quick links --

export async function addOrgLink(organizationId: string, label: string, rawUrl: string): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    const clean = label.trim();
    if (clean.length < 1 || clean.length > 60) throw new Error("Give the link a name of up to 60 characters.");

    let url: URL;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`);
    } catch {
      throw new Error("Enter a valid web address.");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Links must start with http:// or https://.");

    const { count } = await supabase
      .from("organization_links")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId);
    if ((count ?? 0) >= MAX_LINKS) throw new Error(`You can pin up to ${MAX_LINKS} links.`);

    const { error } = await supabase
      .from("organization_links")
      .insert({ organization_id: organizationId, label: clean, url: url.toString(), position: count ?? 0, created_by: user.id });
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeOrgLink(organizationId: string, linkId: string): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(linkId)) throw new Error("Invalid link id");
    const { error } = await supabase.from("organization_links").delete().eq("id", linkId).eq("organization_id", organizationId);
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// -------------------------------------------------------------- deadlines --

export async function addOrgDeadline(organizationId: string, title: string, dueDate: string): Promise<OrgActionResult> {
  try {
    const { supabase, user } = await requireOrgManager(organizationId);
    const clean = title.trim();
    if (clean.length < 1 || clean.length > 120) throw new Error("Give the deadline a title of up to 120 characters.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(Date.parse(dueDate))) throw new Error("Pick a date.");

    const { count } = await supabase
      .from("organization_deadlines")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId);
    if ((count ?? 0) >= MAX_DEADLINES) throw new Error(`You can keep up to ${MAX_DEADLINES} deadlines. Remove old ones first.`);

    const { error } = await supabase
      .from("organization_deadlines")
      .insert({ organization_id: organizationId, title: clean, due_date: dueDate, created_by: user.id });
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeOrgDeadline(organizationId: string, deadlineId: string): Promise<OrgActionResult> {
  try {
    const { supabase } = await requireOrgManager(organizationId);
    if (!UUID_RE.test(deadlineId)) throw new Error("Invalid deadline id");
    const { error } = await supabase.from("organization_deadlines").delete().eq("id", deadlineId).eq("organization_id", organizationId);
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
