export const DRAFT_LIMITS = {
  titleMax: 120,
  descriptionMax: 1000,
  quoteMax: 300,
  maxItems: 20,
} as const;

/** Same number the database enforces in approve_task_drafts(). */
export const MAX_APPROVE_AT_ONCE = 20;

/** Same number the database enforces in set_draft_assignees(). */
export const MAX_ASSIGNEES = 25;

export const DRAFT_PRIORITIES = ["critical", "high", "normal", "low"] as const;
export type DraftPriority = (typeof DRAFT_PRIORITIES)[number];

export const DRAFT_STATUSES = ["pending review", "approved", "rejected"] as const;
export const PENDING_REVIEW = "pending review";

export const DRAFT_COLUMNS =
  "id, batch_id, organization_id, title, description, priority, " +
  "suggested_committee_id, suggested_assignee_id, needs_assignee, " +
  "source_quote, due_date, status, created_at, updated_at";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** True only for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}


export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, max);
}

/** Single-line version (titles, names). */
export function cleanLine(v: unknown, max: number): string {
  return cleanText(v, max * 2).replace(/\s+/g, " ").trim().slice(0, max);
}

type PatchResult =
  | { ok: true; patch: Record<string, string | null> }
  | { ok: false; error: string };


export function validateDraftPatch(input: unknown): PatchResult {
  const fail = (error: string): PatchResult => ({ ok: false, error });
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return fail("Send an object.");
  }
  const body = input as Record<string, unknown>;
  const allowed = [
    "title",
    "description",
    "priority",
    "suggested_committee_id",
    "suggested_assignee_id",
  ];
  if (Object.keys(body).some((k) => !allowed.includes(k))) return fail("Unknown field.");

  const patch: Record<string, string | null> = {};

  if ("title" in body) {
    const t = cleanLine(body.title, DRAFT_LIMITS.titleMax);
    if (!t) return fail("Title cannot be empty.");
    patch.title = t;
  }
  if ("description" in body) {
    patch.description = cleanText(body.description, DRAFT_LIMITS.descriptionMax);
  }
  if ("priority" in body) {
    if (!DRAFT_PRIORITIES.includes(body.priority as DraftPriority)) {
      return fail("Invalid priority.");
    }
    patch.priority = body.priority as string;
  }
  for (const key of ["suggested_committee_id", "suggested_assignee_id"] as const) {
    if (key in body) {
      const v = body[key];
      if (v === null) patch[key] = null;
      else if (isUuid(v)) patch[key] = v;
      else return fail("Invalid id.");
    }
  }

  if (Object.keys(patch).length === 0) return fail("Nothing to update.");
  return { ok: true, patch };
}

/** A list of 0 to MAX_ASSIGNEES distinct user ids, in the order they were picked. */
export function validateAssigneeIds(
  input: unknown
): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "assignee_ids must be a list." };
  if (!input.every(isUuid)) return { ok: false, error: "Invalid member id." };
  const ids = Array.from(new Set(input as string[]));
  if (ids.length > MAX_ASSIGNEES) {
    return { ok: false, error: `A task can have at most ${MAX_ASSIGNEES} assignees.` };
  }
  return { ok: true, ids };
}
