"use client";

import { useMemo, useState } from "react";
import { removeMember, updateMember } from "@/app/actions/org";
import { ORG_ASSIGNABLE_ROLES, type UserRole } from "@/lib/types/roles";
import type { AdminCommittee, OrgMember } from "@/lib/types/admin";
import { initials } from "@/app/admin/ui";
import Modal from "./Modal";
import InviteDialog from "./InviteDialog";
import type { OrgInviteLink } from "@/lib/types/orgHub";
import type { OrgInvite } from "@/lib/types/admin";
import { Flash, useRun } from "./useRun";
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
        if (committeeFilter === "none" ? m.committee_id !== null : committeeFilter && m.committee_id !== committeeFilter) return false;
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
          <button type="button" onClick={() => setInviting(true)} className={btnAccent}>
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
        <ul className="mt-3 divide-y divide-neutral-200 overflow-hidden rounded-3xl border border-neutral-200 bg-white">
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
                <span className="w-36 truncate text-sm text-[#404040]">
                  {m.committee_id ? committeeName.get(m.committee_id) ?? "—" : <span className="text-neutral-400">No committee</span>}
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
  const [committeeId, setCommitteeId] = useState(member?.committee_id ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!member) return <Modal open={false} onClose={onClose} title="Edit member">{null}</Modal>;
  const name = member.full_name || member.username || member.email || "this member";
  const needsCommittee = role === "Committee Head" && !committeeId;
  const unchanged = role === member.role && (committeeId || null) === member.committee_id;

  function save() {
    run(
      "save",
      () => updateMember(organizationId, member!.id, { role, committeeId: committeeId || null }),
      "Member updated.",
      onClose
    );
  }

  return (
    <Modal open onClose={onClose} title={`Edit ${name}`}>
      <div className="space-y-4">
        <div>
          <label htmlFor="edit-role" className={fieldLabel}>Role in this organization</label>
          <select
            id="edit-role"
            value={role}
            disabled={isSelf}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className={`${selectClass} w-full`}
          >
            {ORG_ASSIGNABLE_ROLES.map((r) => (
              <option key={r} value={r}>{orgRoleLabel(r)}</option>
            ))}
          </select>
          {isSelf && <p className="mt-1.5 text-[13px] text-[#6b6b6b]">You can&apos;t change your own role.</p>}
          {role === "Committee Head" && !isSelf && (
            <p className="mt-1.5 text-[13px] text-[#6b6b6b]">The current head of that committee goes back to Member.</p>
          )}
        </div>
        <div>
          <label htmlFor="edit-committee" className={fieldLabel}>Committee</label>
          <select id="edit-committee" value={committeeId} onChange={(e) => setCommitteeId(e.target.value)} className={`${selectClass} w-full`}>
            <option value="">No committee</option>
            {committees.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {needsCommittee && <p role="alert" className="mt-1.5 text-[13px] font-semibold text-red-700">A Committee Head needs a committee. Choose one.</p>}
        </div>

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
            <button type="button" onClick={save} disabled={busy === "save" || needsCommittee || unchanged} className={btnDark}>
              {busy === "save" ? "Saving…" : "Save changes"}
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}
