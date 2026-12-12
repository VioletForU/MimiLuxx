"use client";

import { useState } from "react";
import Link from "next/link";
import Modal from "@/components/org/Modal";
import { Avatar, AvatarStack, type Person } from "@/components/Avatar";
import { SavedAttachments } from "@/components/attachments/TaskAttachments";
import { btnAccent, btnOutline, btnSmall, rowCard } from "@/components/org/ui";

export type OrgTaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  /** "2026-12-11" or null */
  due_date: string | null;
  /** Already formatted on the server, e.g. "Dec 11, 2026". */
  dueText: string | null;
  createdText: string;
  owner: Person;
  /** Names of the people the task is assigned to (empty when nobody is). */
  assignees: Person[];
  priorityLabel: string;
  mine: boolean;
  canEdit: boolean;
  /** Where "Open" goes: the task panel for your own tasks, the edit form for managers. */
  href: string;
};

const BADGE: Record<string, string> = {
  Completed: "bg-green-100 text-green-700",
  Overdue: "bg-red-100 text-red-700",
  "Due Today": "bg-orange-100 text-orange-700",
  "Due Soon": "bg-yellow-100 text-yellow-800",
  Upcoming: "bg-blue-100 text-blue-700",
  "No Deadline": "bg-gray-100 text-gray-600",
};

const STATUS_TEXT: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Submitted",
  blocked: "Blocked",
};

const STATUS_BADGE: Record<string, string> = {
  todo: "bg-neutral-100 text-neutral-700",
  in_progress: "bg-blue-100 text-blue-700",
  done: "bg-green-100 text-green-700",
  blocked: "bg-purple-100 text-purple-700",
};

/** "Ana", "Ana, Ben" or "Ana, Ben +2" so a long list never breaks the row. */
function assignedText(people: Person[]) {
  const names = people.map((p) => p.name);
  return names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

/**
 * The organization's task list. Clicking a task opens a floating preview (a dialog) over the
 * list instead of leaving the page, so people can glance at a task and carry on.
 */
export default function OrgTaskList({ tasks, createdId }: { tasks: OrgTaskRow[]; createdId?: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = tasks.find((t) => t.id === openId) ?? null;

  return (
    <>
      <ul className="space-y-2">
        {tasks.map((t) => (
          <li
            key={t.id}
            className={`${rowCard} p-0 ${t.id === createdId ? "ring-4 ring-[var(--org-accent)]/40" : ""}`}
          >
            <button
              type="button"
              onClick={() => setOpenId(t.id)}
              aria-haspopup="dialog"
              className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)]"
            >
              <span className="flex min-w-0 items-center gap-3">
                <AvatarStack people={t.assignees.length > 0 ? t.assignees : [t.owner]} max={3} size="md" />
                <span className="min-w-0">
                <span className="block truncate font-bold text-[#111111]">{t.title}</span>
                <span className="block text-xs text-[#6b6b6b]">
                  {t.assignees.length > 0 ? `Assigned to ${assignedText(t.assignees)}` : t.owner.name}
                  {t.dueText ? ` · Due ${t.dueText}` : " · No deadline"}
                </span>
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_BADGE[t.status] ?? "bg-neutral-100 text-neutral-700"}`}>
                  {STATUS_TEXT[t.status] ?? t.status}
                </span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${BADGE[t.priorityLabel]}`}>{t.priorityLabel}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <Modal open={!!open} onClose={() => setOpenId(null)} title={open?.title ?? "Task"}>
        {open && (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${BADGE[open.priorityLabel]}`}>{open.priorityLabel}</span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_BADGE[open.status] ?? "bg-neutral-100 text-neutral-700"}`}>
                {STATUS_TEXT[open.status] ?? open.status}
              </span>
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="font-bold text-[#111111]">Assigned to</dt>
              <dd className={open.assignees.length > 0 ? "text-neutral-800" : "text-neutral-400"}>
                {open.assignees.length > 0 ? (
                  <ul className="grid gap-1.5">
                    {open.assignees.map((p, i) => (
                      <li key={`${p.name}-${i}`} className="flex items-center gap-2 font-semibold">
                        <Avatar person={p} size="md" />
                        {p.name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  "Nobody yet"
                )}
              </dd>
              <dt className="font-bold text-[#111111]">Created by</dt>
              <dd className="flex items-center gap-2 text-neutral-700">
                <Avatar person={open.owner} size="sm" />
                {open.owner.name}
              </dd>
              <dt className="font-bold text-[#111111]">Deadline</dt>
              <dd className="text-neutral-700">{open.dueText ?? "No deadline"}</dd>
              <dt className="font-bold text-[#111111]">Created</dt>
              <dd className="text-neutral-700">{open.createdText}</dd>
            </dl>

            <div>
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-neutral-500">Description</p>
              {open.description ? (
                <p className="whitespace-pre-wrap text-sm text-neutral-700">{open.description}</p>
              ) : (
                <p className="text-sm text-neutral-400">No description.</p>
              )}
            </div>

            {/* Everyone who can see the task can open its files (migration 025). Renders nothing when there are none. */}
            <SavedAttachments key={open.id} taskId={open.id} readOnly />

            <div className="flex flex-wrap justify-end gap-2 border-t border-neutral-100 pt-4">
              <button type="button" onClick={() => setOpenId(null)} className={`${btnOutline} ${btnSmall}`}>
                Close
              </button>
              {open.canEdit && (
                <Link href={open.href} className={`${btnAccent} ${btnSmall}`}>
                  {open.mine ? "Open in My Tasks" : "Edit task"}
                </Link>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
