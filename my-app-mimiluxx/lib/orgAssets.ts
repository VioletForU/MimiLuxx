import type { SupabaseClient } from "@supabase/supabase-js";

export const ORG_ASSETS_BUCKET = "org-assets";
export const MAX_ORG_IMAGE_BYTES = 5 * 1024 * 1024;

const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** A message if the file can't be used as a logo or banner, otherwise null. */
export function validateOrgImage(file: File): string | null {
  if (!TYPES[file.type]) return "Use a PNG, JPG, WebP or GIF image.";
  if (file.size > MAX_ORG_IMAGE_BYTES) return "The image must be under 5 MB.";
  return null;
}

/** Upload to the organization's own folder and return the public address. Browser only. */
export async function uploadOrgImage(
  supabase: SupabaseClient,
  organizationId: string,
  kind: "logo" | "banner",
  file: File
): Promise<string> {
  const problem = validateOrgImage(file);
  if (problem) throw new Error(problem);

  const path = `${organizationId}/${kind}-${crypto.randomUUID()}.${TYPES[file.type]}`;
  const { error } = await supabase.storage
    .from(ORG_ASSETS_BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  if (error) {
    throw new Error(
      /Bucket not found/i.test(error.message)
        ? "Image uploads aren't set up yet. Run supabase/migrations/015_org_hub.sql."
        : /row-level security|violates/i.test(error.message)
          ? "You don't have permission to change this organization's images."
          : error.message
    );
  }
  return supabase.storage.from(ORG_ASSETS_BUCKET).getPublicUrl(path).data.publicUrl;
}
