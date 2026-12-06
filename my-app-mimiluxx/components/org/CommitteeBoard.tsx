"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  addCommittee, addCommitteeMember, removeCommittee, removeCommitteeMember, setCommitteeHead, updateCommittee,
} from "@/app/actions/org";
import { MAX_COMMITTEES_PER_ORGANIZATION } from "@/lib/types/roles";
import type { AdminCommittee, OrgMember } from "@/lib/types/admin";
import { initials } from "@/app/admin/ui";
import Modal from "./Modal";
import { Flash, useRun } from "./useRun";
import {
  btnAccent, btnDark, btnGhostDanger, btnOutline, btnSmall, fieldLabel, helpText, inputClass, orgRoleLabel, rowCard, selectClass, widget,
} from "./ui";

const nameOf = (m: OrgMember) => m.full_name || m.username || m.email || "Unnamed member";

type Dialog = { kind: "create" } | { kind: "manage"; id: string } | null;

export default function CommitteeBoard({
  organizationId,
  orgSlug,
  committees,
  members,
  canManage,
  editableIds,
  openableIds,
  myCommitteeIds,
}: {
  organizationId: string;
  orgSlug: string;
  committees: AdminCommittee[];
  members: OrgMember[];
  canManage: boolean;
  /** Committees this person may edit (all of them for a manager, only their own for a head). */
  editableIds: string[];
  /** Committees whose member folders this person may open. */
  openableIds: string[];
  myCommitteeIds: string[];
}) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const atLimit = committees.length >= MAX_COMMITTEES_PER_ORGANIZATION;
  const managing = dialog?.kind === "manage" ? committees.find((c) => c.id === dialog.id) ?? null : null;

  return (
    <div data-tour="committees-board">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[#6b6b6b]">
          {committees.length} of {MAX_COMMITTEES_PER_ORGANIZATION} committees
        </p>
        {canManage && (
          <button type="button" onClick={() => setDialog({ kind: "create" })} disabled={atLimit} className={btnAccent} data-tour="committee-new">
            New committee
          </button>
        )}
      </div>

      {committees.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-[#F6F6F6] px-5 py-8 text-center text-sm text-[#6b6b6b]">
          No committees yet.{canManage ? " Create the first one to start organizing your members." : " The officers will add them."}
        </p>
      ) : (
        <ul className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {committees.map((c) => {
            const roster = members.filter((m) => m.committee_ids.includes(c.id));
            const heads = roster.filter((m) => m.head_of.includes(c.id));
            const mine = myCommitteeIds.includes(c.id);
            return (
              <li key={c.id} className={`${widget} flex flex-col ${mine ? "ring-2 ring-[var(--org-accent)]" : ""}`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-lg font-extrabold leading-tight tracking-tight">{c.name}</h3>
                  {mine && <span className="shrink-0 rounded-full bg-[var(--org-accent)] px-2.5 py-1 text-xs font-bold text-[var(--org-accent-ink)]">Yours</span>}
                </div>
                <p className="mt-2 line-clamp-3 min-h-[3.75rem] text-sm leading-relaxed text-[#404040]">
                  {c.description || <span className="text-neutral-400">No description yet.</span>}
                </p>
                <dl className="mt-4 space-y-1 text-sm">
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-[#6b6b6b]">Head</dt>
                    <dd className="min-w-0 font-semibold">{heads.length ? heads.map(nameOf).join(", ") : <span className="font-normal text-neutral-400">No head yet</span>}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-[#6b6b6b]">Members</dt>
                    <dd className="font-semibold">{roster.length}</dd>
                  </div>
                </dl>
                <div className="mt-5 flex flex-wrap gap-2 pt-1">
                  {editableIds.includes(c.id) && (
                    <button type="button" onClick={() => setDialog({ kind: "manage", id: c.id })} className={`${btnDark} ${btnSmall}`} data-tour={c.id === committees[0]?.id ? "committee-manage" : undefined}>
                      Manage
                    </button>
                  )}
                  {openableIds.includes(c.id) && (
                    <Link href={`/orgs/${orgSlug}/folders/${c.id}`} className={`${btnOutline} ${btnSmall}`}>
                      Open folders
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={dialog?.kind === "create"} onClose={() => setDialog(null)} title="New committee">
        <CreateForm organizationId={organizationId} onDone={() => setDialog(null)} />
      </Modal>

      <Modal open={managing !== null} onClose={() => setDialog(null)} title={managing ? `Manage ${managing.name}` : "Manage committee"} wide>
        {managing && (
          <ManageCommittee
            key={managing.id}
            organizationId={organizationId}
            committee={managing}
            members={members}
            canManage={canManage}
            onDeleted={() => setDialog(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function CreateForm({ organizationId, onDone }: { organizationId: string; onDone: () => void }) {
  const { busy, notice, run } = useRun();
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    run("create", () => addCommittee(organizationId, name, about), "Committee created.", onDone);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="new-c-name" className={fieldLabel}>Name</label>
        <input id="new-c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Events" className={`${inputClass} w-full`} autoFocus />
      </div>
      <div>
        <label htmlFor="new-c-about" className={fieldLabel}>What does it do? (optional)</label>
        <textarea id="new-c-about" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={280} rows={3} className={`${inputClass} w-full`} />
        <p className={helpText}>{about.length}/280</p>
      </div>
      <Flash notice={notice} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className={btnOutline}>Cancel</button>
        <button type="submit" disabled={busy === "create" || name.trim().length < 2} className={btnDark}>
          {busy === "create" ? "Creating…" : "Create committee"}
        </button>
      </div>
    </form>
  );
}

function ManageCommittee({
  organizationId,
  committee,
  members,
  canManage,
  onDeleted,
}: {
  organizationId: string;
  committee: AdminCommittee;
  members: OrgMember[];
  canManage: boolean;
  onDeleted: () => void;
}) {
  const { busy, notice, run } = useRun();
  const [name, setName] = useState(committee.name);
  const [about, setAbout] = useState(committee.description ?? "");
  const [headPick, setHeadPick] = useState("");
  const [addPick, setAddPick] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const roster = members.filter((m) => m.committee_ids.includes(committee.id));
  const head = roster.find((m) => m.head_of.includes(committee.id)) ?? null;
  // Heads: plain members (including people who lead other committees). Add list: anyone not in this committee yet.
  const headChoices = members.filter((m) => (m.role === "Member" || m.role === "Committee Head") && m.id !== head?.id);
  const addChoices = members.filter((m) => m.role !== "President" && !m.committee_ids.includes(committee.id));
  const detailsChanged = name.trim() !== committee.name || about.trim() !== (committee.description ?? "");

  return (
    <div className="space-y-7">
      <Flash notice={notice} />

      <section aria-labelledby="c-details" className="space-y-3">
        <h3 id="c-details" className="font-extrabold">Details</h3>
        <div>
          <label htmlFor="c-name" className={fieldLabel}>Name</label>
          <input id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${inputClass} w-full`} />
        </div>
        <div>
          <label htmlFor="c-about" className={fieldLabel}>Description</label>
          <textarea id="c-about" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={280} rows={3} className={`${inputClass} w-full`} />
          <p className={helpText}>{about.length}/280</p>
        </div>
        <button
          type="button"
          disabled={busy === "details" || !detailsChanged || name.trim().length < 2}
          onClick={() => run("details", () => updateCommittee(organizationId, committee.id, { name, description: about }), "Committee saved.")}
          className={btnDark}
        >
          {busy === "details" ? "Saving…" : "Save details"}
        </button>
      </section>

      {canManage && (
        <section aria-labelledby="c-head" className="space-y-3">
          <h3 id="c-head" className="font-extrabold">Committee head</h3>
          <p className="text-sm text-[#404040]">
            {head ? <>Currently <strong>{nameOf(head)}</strong>.</> : "No head yet."} Choosing someone new moves the current head back to Member.
          </p>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="c-head-pick">Choose a head</label>
            <select id="c-head-pick" value={headPick} onChange={(e) => setHeadPick(e.target.value)} className={`${selectClass} min-w-[220px] flex-1`}>
              <option value="">Choose a member…</option>
              {headChoices.map((m) => (
                <option key={m.id} value={m.id}>
                  {nameOf(m)}{m.head_of.length > 0 ? ` (leads ${m.head_of.length} other)` : ""}
                </option>
              ))}
            </select>
            <button type="button" disabled={!headPick || busy === "head"} onClick={() => run("head", () => setCommitteeHead(organizationId, committee.id, headPick), "Committee head updated.", () => setHeadPick(""))} className={btnDark}>
              Make head
            </button>
            {head && (
              <button type="button" disabled={busy === "head"} onClick={() => run("head", () => setCommitteeHead(organizationId, committee.id, null), "Head removed.")} className={btnOutline}>
                Remove head
              </button>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="c-roster" className="space-y-3">
        <h3 id="c-roster" className="font-extrabold">Members ({roster.length})</h3>
        {roster.length === 0 ? (
          <p className="text-sm text-[#6b6b6b]">No one is in this committee yet.</p>
        ) : (
          <ul className="space-y-2">
            {roster.map((m) => {
              const isHead = m.head_of.includes(committee.id);
              return (
                <li key={m.id} className={`${rowCard} flex items-center gap-3 border border-neutral-200`}>
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#111111] text-xs font-extrabold text-white" aria-hidden="true">{initials(nameOf(m))}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{nameOf(m)}</span>
                    <span className="text-xs text-[#6b6b6b]">{isHead ? "Committee head" : orgRoleLabel(m.role === "Committee Head" ? "Member" : m.role)}</span>
                  </span>
                  {(!isHead || canManage) && (
                    <button type="button" disabled={busy === `r-${m.id}`} onClick={() => run(`r-${m.id}`, () => removeCommitteeMember(organizationId, committee.id, m.id), "Member removed from the committee.")} className={btnGhostDanger} aria-label={`Remove ${nameOf(m)} from ${committee.name}`}>
                      Remove
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <label className="sr-only" htmlFor="c-add-pick">Add a member</label>
          <select id="c-add-pick" value={addPick} onChange={(e) => setAddPick(e.target.value)} className={`${selectClass} min-w-[220px] flex-1`}>
            <option value="">{addChoices.length ? "Add a member…" : "Everyone is already in this committee"}</option>
            {addChoices.map((m) => <option key={m.id} value={m.id}>{nameOf(m)}</option>)}
          </select>
          <button type="button" disabled={!addPick || busy === "add"} onClick={() => run("add", () => addCommitteeMember(organizationId, committee.id, addPick), "Member added.", () => setAddPick(""))} className={btnDark}>
            Add
          </button>
        </div>
        <p className={helpText}>People can belong to several committees. Adding someone here doesn&apos;t take them out of their others.</p>
      </section>

      {canManage && (
        <section aria-labelledby="c-danger" className="border-t border-neutral-200 pt-5">
          <h3 id="c-danger" className="font-extrabold">Delete committee</h3>
          <p className="mt-1 text-sm text-[#404040]">Its members stay in the organization with no committee, and its head becomes a Member.</p>
          {confirmDelete ? (
            <div className="mt-3 flex items-center gap-2">
              <button type="button" disabled={busy === "delete"} onClick={() => run("delete", () => removeCommittee(organizationId, committee.id), "Committee deleted.", onDeleted)} className={`${btnDark} ${btnSmall} !bg-red-700 hover:!bg-red-800`}>
                Yes, delete {committee.name}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className={`${btnOutline} ${btnSmall}`}>Keep it</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className={`${btnGhostDanger} mt-2 -ml-3`}>Delete this committee</button>
          )}
        </section>
      )}
    </div>
  );
}
