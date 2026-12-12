export type TaskPriority = {
  score: number;
  label: "Completed" | "Overdue" | "Due Today" | "Due Soon" | "Upcoming" | "No Deadline";
};

/**
 * Basic priority score based on deadline proximity.
 * Higher score = more urgent. A finished task is never urgent, so a
 * "done" status wins over the deadline and sinks below everything else.
 */
/**
 * The time zone "today" is counted in when this runs on the SERVER (Vercel runs in UTC, which
 * is 8 hours behind Manila, so tasks flipped to "Due Today"/"Overdue" at 8 AM instead of midnight).
 * In the browser the person's own time zone is used. Set NEXT_PUBLIC_APP_TIME_ZONE to change it.
 */
export const APP_TIME_ZONE = process.env.NEXT_PUBLIC_APP_TIME_ZONE || "Asia/Manila";

const DAY_MS = 1000 * 60 * 60 * 24;

/** A calendar date as a whole day number, so comparisons never depend on the clock's time zone. */
function dayNumber(y: number, m: number, d: number) {
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** Today's day number in `timeZone` (default: the browser's own zone, or APP_TIME_ZONE on the server). */
export function todayDayNumber(now: Date = new Date(), timeZone?: string): number {
  const zone = timeZone ?? (typeof window === "undefined" ? APP_TIME_ZONE : undefined);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now)
    .reduce<Record<string, number>>((acc, p) => (p.type === "literal" ? acc : { ...acc, [p.type]: Number(p.value) }), {});
  return dayNumber(parts.year, parts.month, parts.day);
}

/** "2026-12-11" (or an ISO timestamp, whose date part is used) as a day number. */
function dueDayNumber(dueDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dueDate);
  return m ? dayNumber(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

export function getTaskPriority(
  dueDate: string | null,
  status?: string | null,
  { now = new Date(), timeZone }: { now?: Date; timeZone?: string } = {}
): TaskPriority {
  if (status === "done") {
    return { score: -1, label: "Completed" };
  }

  const due = dueDate ? dueDayNumber(dueDate) : null;
  if (due === null) {
    return { score: 0, label: "No Deadline" };
  }

  const daysUntilDue = due - todayDayNumber(now, timeZone);

  if (daysUntilDue < 0) {
    // Overdue tasks get higher urgency the longer they've been overdue.
    return { score: 100 + Math.abs(daysUntilDue), label: "Overdue" };
  }
  if (daysUntilDue === 0) {
    return { score: 90, label: "Due Today" };
  }
  if (daysUntilDue <= 3) {
    return { score: 70 - daysUntilDue, label: "Due Soon" };
  }
  return { score: Math.max(10, 50 - daysUntilDue), label: "Upcoming" };
}
