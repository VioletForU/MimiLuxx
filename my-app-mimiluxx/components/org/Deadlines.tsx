"use client";

import { useState, type FormEvent } from "react";
import { addOrgDeadline, removeOrgDeadline } from "@/app/actions/orgProfile";
import type { OrgDeadline } from "@/lib/types/orgHub";
import { formatDate, inputClass } from "@/app/admin/ui";
import { Flash, useRun } from "./useRun";
import { btnDark, btnGhostDanger, btnSmall, rowCard, widget, widgetTitle } from "./ui";

export default function Deadlines({
  organizationId,
  deadlines,
  canEdit,
}: {
  organizationId: string;
  deadlines: OrgDeadline[];
  canEdit: boolean;
}) {
  const { busy, notice, run } = useRun();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");

  function onAdd(e: FormEvent) {
    e.preventDefault();
    run("add", () => addOrgDeadline(organizationId, title, date), "Deadline added.", () => {
      setTitle("");
      setDate("");
    });
  }

  return (
    <section className={widget} aria-labelledby="deadlines-title" data-tour="org-deadlines">
      <h2 id="deadlines-title" className={widgetTitle}>Upcoming deadlines</h2>
      {deadlines.length === 0 ? (
        <p className="mt-3 text-sm text-[#6b6b6b]">
          {canEdit ? "Add dates the whole organization should know about." : "No deadlines coming up."}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {deadlines.map((d) => (
            <li key={d.id} className={`${rowCard} flex items-center justify-between gap-3`}>
              <div className="min-w-0">
                <p className="truncate font-bold text-[#111111]">{d.title}</p>
                <p className="text-xs text-[#6b6b6b]">{formatDate(d.due_date)}</p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy === `del-${d.id}`}
                  onClick={() => run(`del-${d.id}`, () => removeOrgDeadline(organizationId, d.id), "Deadline removed.")}
                  className={btnGhostDanger}
                  aria-label={`Remove ${d.title}`}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <form onSubmit={onAdd} className="mt-4 space-y-2">
          <input aria-label="Deadline title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is due?" maxLength={120} className={`${inputClass} w-full`} />
          <input aria-label="Due date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} w-full`} />
          <button type="submit" disabled={busy === "add" || !title.trim() || !date} className={`${btnDark} ${btnSmall}`}>
            Add deadline
          </button>
        </form>
      )}
      <div className="mt-3"><Flash notice={notice} /></div>
    </section>
  );
}
