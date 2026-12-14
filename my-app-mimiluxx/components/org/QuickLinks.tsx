"use client";

import { useState, type FormEvent } from "react";
import { addOrgLink, removeOrgLink } from "@/app/actions/orgProfile";
import type { OrgLink } from "@/lib/types/orgHub";
import { Flash, useRun } from "./useRun";
import { btnDark, btnGhostDanger, btnSmall, inputClass, rowCard, widget, widgetTitle } from "./ui";

function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default function QuickLinks({
  organizationId,
  links,
  canEdit,
}: {
  organizationId: string;
  links: OrgLink[];
  canEdit: boolean;
}) {
  const { busy, notice, run } = useRun();
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");

  function onAdd(e: FormEvent) {
    e.preventDefault();
    run("add", () => addOrgLink(organizationId, label, url), "Link added.", () => {
      setLabel("");
      setUrl("");
    });
  }

  return (
    <section className={widget} aria-labelledby="links-title" data-tour="org-quicklinks">
      <h2 id="links-title" className={widgetTitle}>Quick links</h2>
      {links.length === 0 ? (
        <p className="mt-3 text-sm text-[#6b6b6b]">
          {canEdit ? "Pin the forms, drives and chats people keep asking for." : "No links pinned yet."}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {links.map((l) => (
            <li key={l.id} className={`${rowCard} flex items-center justify-between gap-3`}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)]"
              >
                <span className="block truncate font-bold text-[#111111] hover:underline">{l.label}</span>
                <span className="block truncate text-xs text-[#6b6b6b]">{host(l.url)}</span>
              </a>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy === `del-${l.id}`}
                  onClick={() => run(`del-${l.id}`, () => removeOrgLink(organizationId, l.id), "Link removed.")}
                  className={btnGhostDanger}
                  aria-label={`Remove ${l.label}`}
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
          <input aria-label="Link name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name, e.g. Member handbook" maxLength={60} className={`${inputClass} w-full`} />
          <input aria-label="Link address" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" className={`${inputClass} w-full`} />
          <button type="submit" disabled={busy === "add" || !label.trim() || !url.trim()} className={`${btnDark} ${btnSmall}`}>
            Add link
          </button>
        </form>
      )}
      <div className="mt-3"><Flash notice={notice} /></div>
    </section>
  );
}
