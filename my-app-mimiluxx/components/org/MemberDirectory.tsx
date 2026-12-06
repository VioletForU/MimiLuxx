"use client";

import { useMemo, useState } from "react";
import { removeMember, setMemberCommittees, updateMember } from "@/app/actions/org";
import { ORG_ASSIGNABLE_ROLES, type UserRole } from "@/lib/types/roles";
import type { AdminCommittee, OrgMember } from "@/lib/types/admin";
import { initials } from "@/app/admin/ui";
import Modal from "./Modal";
import InviteDialog from "./InviteDialog";
import type { OrgInviteLink } from "@/lib/types/orgHub";
import type { OrgInvite } from "@/lib/types/admin";
import { Flash, useRun } from "./useRun";
import type { OrgActionResult } from "@/lib/types/admin";
import {
  ROLE_RANK, btnAccent, btnDark, btnGhostDanger, btnOutline, btnSmall, fieldLabel, inputClass, orgRoleLabel, roleChipClass, selectClass,
} from "./ui";

export default function MemberDirectory({
  organizationId,
  members,
  committees,
  currentUserId,
  canManage,
  invites,
  inviteLinks,
  openInvite,
}: {
  organizationId: string;
  members: OrgMember[];
  committees: AdminCommittee[];
  currentUserId: string;
  canManage: boolean;
  invites: OrgInvite[];
  inviteLinks: OrgInviteLink[];
  openInvite: boolean;
}) {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [committeeFilter, setCommitteeFilter] = useState("");
  const [editing, setEditing] = useState<OrgMember | null>(null);
  const [inviting, setInviting] = useState(openInvite && canManage);

  const committeeName = useMemo(() => new Map(committees.map((c) => [c.id, c.name])), [committees]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members
      .filter((m) => {
        if (roleFilter && m.role !== roleFilter) return false;
        if (committeeFilter === "none" ? m.committee_ids.length > 0 : committeeFilter && !m.committee_ids.includes(committeeFilter)) return false;
        if (!q) return true;
        return [m.full_name, m.username, m.email].some((v) => v?.toLowerCase().includes(q));
      })
      .sort(
        (a, b) =>
          (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) ||
          (a.full_name || a.username || "").localeCompare(b.full_name || b.username || "")
      );
  }, [members, query, roleFilter, committeeFilter]);

  const filtered = query || roleFilter || committeeFilter;

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="member-search" className={fieldLabel}>Search members</label>
          <input
            id="member-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={canManage ? "Name, username or email" : "Name or username"}
            className={`${inputClass} w-full`}
          />
        </div>
        <div>
          <label htmlFor="role-filter" className={fieldLabel}>Role</label>
          <select id="role-filter" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className={selectClass}>
            <option value="">All roles</option>
            {["President", ...ORG_ASSIGNABLE_ROLES].map((r) => (
              <option key={r} value={r}>{orgRoleLabel(r)}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="committee-filter" className={fieldLabel}>Committee</label>
          <select id="committee-filter" value={committeeFilter} onChange={(e) => setCommitteeFilter(e.target.value)} className={selectClass}>
            <option value="">All committees</option>
            <option value="none">No committee</option>
            {committees.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        {canManage && (
          <button type="button" onClick={() => setInviting(true)} className={btnAccent} data-tour="members-invite">
            Invite members
          </button>
        )}
      </div>

      <p className="mt-4 text-sm text-[#6b6b6b]" aria-live="polite">
        {filtered ? `Showing ${shown.length} of ${members.length} members` : `${members.length} ${members.length === 1 ? "member" : "members"}`}
      </p>

      {shown.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-[#F6F6F6] px-5 py-8 text-center text-sm text-[#6b6b6b]">
          {members.length === 0 ? "No members yet." : "No one matches those filters."}
        </p>
      ) : (
        <ul data-tour="members-list" className="mt-3 divide-y divide-neutral-200 overflow-hidden rounded-3xl border border-neutral-200 bg-white">
          {shown.map((m) => {
            const name = m.full_name || m.username || m.email || "Unnamed member";
            const editable = canManage && m.role !== "President";
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
                <span
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-[#111111] text-sm font-extrabold text-white"
                  aria-hidden="true"
                >
                  {initials(name)}
                </span>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate font-bold text-[#111111]">
                    {name}
                    {m.user_id === currentUserId && <span className="ml-1.5 text-xs font-semibold text-[#6b6b6b]">(you)</span>}
                  </p>
                  {m.email && <p className="truncate text-xs text-[#6b6b6b]">{m.email}</p>}
                </div>
                <span className={roleChipClass(m.role)}>{orgRoleLabel(m.role)}</span>
                 <span className="flex w-full flex-wrap gap-1 text-sm text-[#404040] sm:w-52">
                  {m.committee_ids.length === 0 ? (
                    <span className="text-neutral-400">No committee</span>
                  ) : (
                    m.committee_ids.map((id) => (
                      <span key={id} className="rounded-full bg-[#F6F6F6] px-2.5 py-0.5 text-xs font-semibold">
                        {committeeName.get(id) ?? "—"}
                        {m.head_of.includes(id) && <span className="text-[var(--org-accent-text)]"> · head</span>}
                      </span>
                    ))
                  )}
                </span>
                {canManage && (
                  <span className="w-16 text-right">
                    {editable && (
                      <button type="button" onClick={() => setEditing(m)} className={`${btnOutline} ${btnSmall}`} aria-label={`Edit ${name}`}>
                        Edit
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <EditMemberDialog
        key={editing?.id ?? "none"}
        member={editing}
        organizationId={organizationId}
        committees={committees}
        isSelf={editing?.user_id === currentUserId}
        onClose={() => setEditing(null)}
      />
      {canManage && (
        <InviteDialog
          open={inviting}
          onClose={() => setInviting(false)}
          organizationId={organizationId}
          committees={committees}
          invites={invites}
          inviteLinks={inviteLinks}
        />
      )}
    </div>
  );
}

function EditMemberDialog({
  member,
  organizationId,
  committees,
  isSelf,
  onClose,
}: {
  member: OrgMember | null;
  organizationId: string;
  committees: AdminCommittee[];
  isSelf: boolean;
  onClose: () => void;
}) {
  const { busy, notice, run } = useRun();
  const [role, setRole] = useState<UserRole>(member?.role ?? "Member");
  // committee id -> does this person lead it? (present = they belong to it)
  const [picked, setPicked] = useState<Map<string, boolean>>(
    () => new Map((member?.committee_ids ?? []).map((id) => [id, member?.head_of.includes(id) ?? false]))
  );
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!member) return <Modal open={false} onClose={onClose} title="Edit member">{null}</Modal>;
  const name = member.full_name || member.username || member.email || "this member";

  // "Committee Head" follows from leading a committee, so it isn't a role you pick here.
  const isHeadNow = member.role === "Committee Head";
  const canLead = role === "Member" || role === "Committee Head";
  const roleChanged = !isHeadNow && role !== member.role;
  const before = new Map(member.committee_ids.map((id) => [id, member.head_of.includes(id)] as [string, boolean]));
  const committeesChanged =
    picked.size !== before.size || Array.from(picked).some(([id, head]) => !before.has(id) || before.get(id) !== head);
  const unchanged = !roleChanged && !committeesChanged;

  function toggleMember(id: string, on: boolean) {
    setPicked((prev) => {
      const next = new Map(prev);
      if (on) next.set(id, false);
      else next.delete(id);
      return next;
    });
  }

  function toggleHead(id: string, on: boolean) {
    setPicked((prev) => new Map(prev).set(id, on));
  }

  function save() {
    run(
      "save",
      async (): Promise<OrgActionResult> => {
        if (roleChanged) {
          const r = await updateMember(organizationId, member!.id, { role });
          if (!r.ok) return r;
        }
        if (committeesChanged) {
          return setMemberCommittees(
            organizationId,
            member!.id,
            Array.from(picked).map(([committeeId, isHead]) => ({ committeeId, isHead: canLead && isHead }))
          );
        }
        return { ok: true };
      },
      "Member updated.",
      onClose
    );
  }

  return (
    <Modal open onClose={onClose} title={`Edit ${name}`}>
      <div className="space-y-5">
        <div>
          <label htmlFor="edit-role" className={fieldLabel}>Role in this organization</label>
          <select
            id="edit-role"
            value={role}
            disabled={isSelf || isHeadNow}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className={`${selectClass} w-full`}
          >
            {isHeadNow ? (
              <option value="Committee Head">{orgRoleLabel("Committee Head")}</option>
            ) : (
              ORG_ASSIGNABLE_ROLES.filter((r) => r !== "Committee Head").map((r) => (
                <option key={r} value={r}>{orgRoleLabel(r)}</option>
              ))
            )}
          </select>
          {isSelf && <p className="mt-1.5 text-[13px] text-[#6b6b6b]">You can&apos;t change your own role.</p>}
          {isHeadNow && !isSelf && (
            <p className="mt-1.5 text-[13px] text-[#6b6b6b]">
              They are a Committee Head because they lead a committee. Untick &ldquo;Head&rdquo; below to change that.
            </p>
          )}
        </div>

        <fieldset>
          <legend className={fieldLabel}>Committees</legend>
          {committees.length === 0 ? (
            <p className="text-sm text-[#6b6b6b]">This organization has no committees yet.</p>
          ) : (
            <ul className="space-y-2">
              {committees.map((c) => {
                const inIt = picked.has(c.id);
                return (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 px-4 py-2.5">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        checked={inIt}
                        onChange={(e) => toggleMember(c.id, e.target.checked)}
                        className="size-4 accent-[var(--org-accent)]"
                      />
                      <span className="truncate text-sm font-semibold">{c.name}</span>
                    </label>
                    <label className={`flex items-center gap-2 text-[13px] ${inIt && canLead ? "cursor-pointer" : "cursor-not-allowed opacity-40"}`}>
                      <input
                        type="checkbox"
                        checked={inIt && canLead && picked.get(c.id) === true}
                        disabled={!inIt || !canLead}
                        onChange={(e) => toggleHead(c.id, e.target.checked)}
                        className="size-4 accent-[var(--org-accent)]"
                      />
                      Head
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-[13px] text-[#6b6b6b]">
            A person can belong to several committees and lead some of them. Each committee has one head, so making this
            person head replaces the current one.
            {!canLead && " Only members can lead a committee."}
          </p>
        </fieldset>

        <Flash notice={notice} />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {!isSelf && (
            confirmRemove ? (
              <span className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy === "remove"}
                  onClick={() => run("remove", () => removeMember(organizationId, member.id), "Member removed.", onClose)}
                  className={`${btnDark} ${btnSmall} !bg-red-700 hover:!bg-red-800`}
                >
                  Yes, remove
                </button>
                <button type="button" onClick={() => setConfirmRemove(false)} className={`${btnOutline} ${btnSmall}`}>Keep</button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmRemove(true)} className={btnGhostDanger}>
                Remove from organization
              </button>
            )
          )}
          <span className="ml-auto flex gap-2">
            <button type="button" onClick={onClose} className={btnOutline}>Cancel</button>
            <button type="button" onClick={save} disabled={busy === "save" || unchanged} className={btnDark}>
              {busy === "save" ? "Saving…" : "Save changes"}
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}
