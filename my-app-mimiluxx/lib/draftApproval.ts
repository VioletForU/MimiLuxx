import type { createClient } from "@/lib/supabase/server";
import { MAX_APPROVE_AT_ONCE } from "@/lib/taskDrafts";
import { NO_EMAILS, emailAssignments, type AssignmentMail, type EmailTally } from "@/lib/taskNotifications";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** What approve_task_drafts() (024_auto_publish_assign_remind.sql) says it did for one draft. */
type Created = {
  draft_id: string;
  task_id: string;
  assignee_id: string;
  assignment: "assignee" | "committee_head" | "approver";
  title: string;
  due_date: string | null;
  organization_id: string;
  in_app: boolean;
};
type Skipped = { draft_id: string; reason: string };

type ExtraCreated = {
  draft_id: string;
  task_id: string;
  assignee_id: string;
  title: string;
  due_date: string | null;
  organization_id: string;
};

export type ApproveOutcome = { status: number; body: Record<string, unknown> };

const SKIP_MESSAGES: Record<string, { status: number; error: string }> = {
  not_allowed: { status: 403, error: "Only the president or a committee head can approve and send tasks." },
  assignee_not_allowed: {
    status: 403,
    error: "A committee head can only assign tasks to members of the committees they lead.",
  },
  already_reviewed: { status: 409, error: "That draft was already approved or rejected." },
  not_found: { status: 404, error: "Draft not found." },
};
// When nothing could be approved, report the most useful reason first.
const SKIP_ORDER = ["not_allowed", "assignee_not_allowed", "already_reviewed", "not_found"];

function isCreated(v: unknown): v is Created {
  const c = v as Partial<Created> | null;
  return !!c && typeof c.draft_id === "string" && typeof c.task_id === "string" && typeof c.assignee_id === "string";
}

/**
 * Approve & Send. The database creates the tasks, marks the drafts approved and writes the
 * in-app notifications in one transaction (so a repeat click can never duplicate anything);
 * afterwards the emails go out. A failed email is logged and reported, never an error here.
 */
export async function approveAndNotify(supabase: Supabase, userId: string, draftIds: string[]): Promise<ApproveOutcome> {
  const ids = Array.from(new Set(draftIds));
  if (ids.length === 0 || ids.length > MAX_APPROVE_AT_ONCE) {
    return { status: 400, body: { error: `Choose between 1 and ${MAX_APPROVE_AT_ONCE} drafts.` } };
  }

  const { data, error } = await supabase.rpc("approve_task_drafts", { p_ids: ids });
  if (error) {
    if (error.code === "42501") return { status: 403, body: { error: "Not allowed." } };
    if (error.code === "22023") return { status: 400, body: { error: "Invalid request." } };
    if (error.code === "PGRST202" || /approve_task_drafts/.test(error.message ?? "")) {
      return {
        status: 500,
        body: { error: "Approve & Send isn't set up yet. Run supabase/migrations/024_auto_publish_assign_remind.sql." },
      };
    }
    console.error("approve drafts failed", error.code);
    return { status: 500, body: { error: "Could not approve the drafts." } };
  }

  const result = (data ?? {}) as { created?: unknown; skipped?: unknown };
  const created = (Array.isArray(result.created) ? result.created : []).filter(isCreated);
  const skipped = (Array.isArray(result.skipped) ? result.skipped : []) as Skipped[];

  if (created.length === 0) {
    const reason = SKIP_ORDER.find((r) => skipped.some((s) => s.reason === r));
    const msg = reason ? SKIP_MESSAGES[reason] : { status: 404, error: "Draft not found." };
    return { status: msg.status, body: { error: msg.error, skipped } };
  }

  // Extra assignees (025_draft_multi_assignees.sql): each one gets their own copy of the task.
  // If that migration isn't applied there are simply no extras, and approving works as before.
  let extras: ExtraCreated[] = [];
  let extrasSkipped = 0;
  const { data: extraData, error: extraError } = await supabase.rpc("create_draft_extra_tasks", {
    p_pairs: created.map((c) => ({ draft_id: c.draft_id, task_id: c.task_id })),
  });
  if (extraError) {
    if (extraError.code !== "PGRST202") console.error("extra assignees failed", extraError.code);
  } else {
    const r = (extraData ?? {}) as { created?: unknown; skipped?: unknown };
    extras = (Array.isArray(r.created) ? r.created : []) as ExtraCreated[];
    extrasSkipped = Array.isArray(r.skipped) ? r.skipped.length : 0;
  }

  // Everyone who was actually assigned gets an email (the approver keeping a task is not "assigned").
  const toEmail: AssignmentMail[] = created
    .filter((c) => c.assignment !== "approver")
    .map((c) => ({
      assigneeId: c.assignee_id,
      taskId: c.task_id,
      title: c.title,
      dueDate: c.due_date,
      organizationId: c.organization_id,
    }));
  for (const x of extras) {
    toEmail.push({
      assigneeId: x.assignee_id,
      taskId: x.task_id,
      title: x.title,
      dueDate: x.due_date,
      organizationId: x.organization_id,
    });
  }

  let emails: EmailTally = { ...NO_EMAILS };
  try {
    const { data: me } = await supabase.from("profiles").select("full_name, username").eq("id", userId).maybeSingle();
    const name = (me?.full_name as string | null)?.trim() || (me?.username as string | null)?.trim() || "A committee lead";
    emails = await emailAssignments(toEmail, name);
  } catch (e) {
    console.error("[email] assignment emails failed:", e instanceof Error ? e.message : e);
    emails = { sent: 0, skipped: 0, failed: toEmail.length };
  }

  return {
    status: 200,
    body: {
      approved: created.length,
      approved_draft_ids: created.map((c) => c.draft_id),
      assigned_to_others: toEmail.filter((c) => c.assigneeId !== userId).length,
      extra_tasks: extras.length,
      extra_skipped: extrasSkipped,
      kept_by_you: created.filter((c) => c.assignment === "approver").length,
      notified_in_app: created.filter((c) => c.in_app).length + extras.length,
      emails,
      skipped,
    },
  };
}
