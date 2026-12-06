import type { SupabaseClient } from "@supabase/supabase-js";

/* ───────────── what kind of file is it? ───────────── */

export type PreviewKind = "image" | "pdf" | "text" | "office" | "other";
export type TextFlavor = "json" | "csv" | "markdown" | "text";

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
const TEXT_EXT = new Set(["txt", "md", "markdown", "csv", "tsv", "json", "log"]);
const OFFICE_EXT = new Set(["doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp"]);

export const extOf = (name: string): string => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");

/** The extension wins; the MIME type is only a fallback (browsers report it inconsistently). */
export function kindOf(name: string, mime: string | null): PreviewKind {
  const ext = extOf(name);
  if (IMAGE_EXT.has(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (TEXT_EXT.has(ext)) return "text";
  if (OFFICE_EXT.has(ext)) return "office";
  if (!ext && mime) {
    if (mime.startsWith("image/")) return "image";
    if (mime === "application/pdf") return "pdf";
    if (mime.startsWith("text/") || mime === "application/json") return "text";
  }
  return "other";
}

export function textFlavorOf(name: string): TextFlavor {
  const ext = extOf(name);
  if (ext === "json") return "json";
  if (ext === "csv" || ext === "tsv") return "csv";
  if (ext === "md" || ext === "markdown") return "markdown";
  return "text";
}

const TYPE_LABELS: Record<string, string> = {
  docx: "Word document",
  doc: "Word document",
  xlsx: "Excel spreadsheet",
  xls: "Excel spreadsheet",
  pptx: "PowerPoint presentation",
  ppt: "PowerPoint presentation",
  zip: "ZIP archive",
  pdf: "PDF document",
  csv: "CSV file",
  tsv: "TSV file",
  json: "JSON file",
  md: "Markdown file",
  txt: "Text file",
  png: "PNG image",
  jpg: "JPEG image",
  jpeg: "JPEG image",
  webp: "WebP image",
  gif: "GIF image",
};

/** "Word document (.docx)" style label for the metadata card. */
export function typeLabel(name: string, mime: string | null): string {
  const ext = extOf(name);
  const label = TYPE_LABELS[ext];
  if (label) return `${label} (.${ext})`;
  if (ext) return `${ext.toUpperCase()} file`;
  return mime ?? "Unknown type";
}

/* ───────────── getting a URL for a stored file ───────────── */

export type FileUrlErrorCode = "missing" | "denied" | "failed";

/** An error with a reason the screen can explain to a reviewer. */
export class FileUrlError extends Error {
  code: FileUrlErrorCode;
  constructor(code: FileUrlErrorCode, message: string) {
    super(message);
    this.name = "FileUrlError";
    this.code = code;
  }
}

function classify(message: string): FileUrlError {
  if (/not found|does not exist|no such/i.test(message)) {
    return new FileUrlError("missing", "This file is missing from storage. It may have been deleted or moved.");
  }
  if (/row-level|not authori[sz]ed|unauthori[sz]ed|permission|forbidden|denied/i.test(message)) {
    return new FileUrlError("denied", "You don't have access to this file.");
  }
  return new FileUrlError("failed", "Could not load this file. Please try again.");
}

/** Buckets configured as public in the migrations; everything else is private and signed. */
const PUBLIC_BUCKETS = new Set(["org-assets", "avatars"]);

const SIGNED_TTL_SECONDS = 600;
/** Reuse a signed URL until it has a minute left, so flipping back and forth costs nothing. */
const REUSE_MS = (SIGNED_TTL_SECONDS - 60) * 1000;

const urlCache = new Map<string, { url: string; expires: number }>();

/**
 * A browser-usable URL for a stored file. Private buckets get a short-lived signed URL
 * (nothing permanent is stored); public buckets get their plain public URL.
 * Pass `download` (true, or the file name to save as) to get an attachment-style URL.
 */
export async function getFileUrl(
  supabase: SupabaseClient,
  bucket: string,
  path: string,
  opts: { download?: string | boolean } = {}
): Promise<string> {
  if (PUBLIC_BUCKETS.has(bucket)) {
    const { data } = supabase.storage.from(bucket).getPublicUrl(path, opts.download ? { download: opts.download } : undefined);
    return data.publicUrl;
  }

  const key = `${bucket}|${path}|${opts.download ? String(opts.download) : ""}`;
  const hit = urlCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.url;

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, SIGNED_TTL_SECONDS, opts.download ? { download: opts.download } : undefined);
  if (error || !data?.signedUrl) throw classify(error?.message ?? "");

  urlCache.set(key, { url: data.signedUrl, expires: Date.now() + REUSE_MS });
  return data.signedUrl;
}

/* ───────────── reading text files ───────────── */

export const MAX_TEXT_BYTES = 512 * 1024;

/** Downloads at most MAX_TEXT_BYTES of a text file, so a huge CSV can't freeze the tab. */
export async function fetchText(url: string, signal?: AbortSignal): Promise<{ text: string; truncated: boolean }> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new FileUrlError("failed", "Could not load this file. Check your connection and try again.");
  }
  if (!res.ok) {
    throw res.status === 404 || res.status === 400
      ? new FileUrlError("missing", "This file is missing from storage. It may have been deleted or moved.")
      : new FileUrlError("failed", "Could not load this file. Please try again.");
  }

  if (!res.body) {
    const text = await res.text();
    return text.length > MAX_TEXT_BYTES ? { text: text.slice(0, MAX_TEXT_BYTES), truncated: true } : { text, truncated: false };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let text = "";
  let received = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (received >= MAX_TEXT_BYTES) {
      truncated = true;
      await reader.cancel();
      break;
    }
  }
  text += decoder.decode();
  return { text: text.replace(/^\uFEFF/, ""), truncated };
}

/** Pretty-prints JSON; returns null when it isn't valid JSON (e.g. it was cut off). */
export function prettyJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/** Small RFC 4180-style parser: quoted fields, escaped quotes, commas/tabs inside quotes. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== ""));
}
