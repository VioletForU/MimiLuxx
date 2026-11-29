"use client";

import { useState, type FormEvent } from "react";
import { createInviteLink, inviteMember, revokeInvite, revokeInviteLink } from "@/app/actions/org";
import { INVITE_LINK_ROLES, ORG_ASSIGNABLE_ROLES, type UserRole } from "@/lib/types/roles";
import type { AdminCommittee, OrgInvite } from "@/lib/types/admin";
import type { OrgInviteLink } from "@/lib/types/orgHub";
import { formatDate } from "@/app/admin/ui";
import Modal from "./Modal";
import { Flash, useRun } from "./useRun";
import { btnDark, btnGhostDanger, btnOutline, btnSmall, fieldLabel, helpText, inputClass, orgRoleLabel, rowCard, selectClass } from "./ui";

type Tab = "email" | "link";

export default function InviteDialog({
  open,
  onClose,
  organizationId,
  committees,
  invites,
  inviteLinks,
}: {
  open: boolean;
  onClose: () => void;
  organizationId: string;
  committees: AdminCommittee[];
  invites: OrgInvite[];
  inviteLinks: OrgInviteLink[];
}) {
  return (
    <Modal open={open} onClose={onClose} title="Invite members" wide>
      <InviteBody organizationId={organizationId} committees={committees} invites={invites} inviteLinks={inviteLinks} />
    </Modal>
  );
}

function InviteBody({
  organizationId,
  committees,
  invites,
  inviteLinks,
}: {
  organizationId: string;
  committees: AdminCommittee[];
  invites: OrgInvite[];
  inviteLinks: OrgInviteLink[];
}) {
  const [tab, setTab] = useState<Tab>("link");
  const { busy, notice, run } = useRun();

  // email invite
  const [email, setEmail] = useState("");
  const [emailRole, setEmailRole] = useState<UserRole>("Member");
  const [emailCommittee, setEmailCommittee] = useState("");

  // link invite
  const [linkRole, setLinkRole] = useState<UserRole>("Member");
  const [linkCommittee, setLinkCommittee] = useState("");
  const [days, setDays] = useState("7");
  const [maxUses, setMaxUses] = useState("");
  const [linkEmails, setLinkEmails] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const committeeName = (id: string | null) => committees.find((c) => c.id === id)?.name;
  const urlFor = (token: string) => `${window.location.origin}/join/${token}`;

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(urlFor(token));
      setCopied(token);
      setTimeout(() => setCopied((c) => (c === token ? null : c)), 2000);
    } catch {
      setCopied(null);
    }
  }

  function onEmail(e: FormEvent) {
    e.preventDefault();
    run("email", () => inviteMember(organizationId, email, emailRole, emailCommittee || null), "Invite sent.", () => {
      setEmail("");
      setEmailCommittee("");
    });
  }

  function onLink(e: FormEvent) {
    e.preventDefault();
    run(
      "link",
      () =>
        createInviteLink(organizationId, {
          role: linkRole,
          committeeId: linkCommittee || null,
          expiresInDays: Number(days),
          maxUses: maxUses.trim() === "" ? null : Number(maxUses),
          emailTo: linkEmails.trim() || undefined,
        }),
      "Link created. Copy it and share it.",
      (r) => {
        setFresh(r.token);
        setLinkEmails("");
        copy(r.token);
      }
    );
  }

  const emailNeedsCommittee = emailRole === "Committee Head" && !emailCommittee;
  const linkNeedsCommittee = linkRole === "Committee Head" && !linkCommittee;

  return (
    <div>
      <div role="tablist" aria-label="Invite method" className="mb-5 inline-flex rounded-full bg-[#F6F6F6] p-1">
        {([["link", "Invite link"], ["email", "Email invite"]] as const).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-full px-4 py-2 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)] ${
              tab === key ? "bg-[#111111] text-white" : "text-neutral-600 hover:text-[#111111]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mb-4"><Flash notice={notice} /></div>

      {tab === "email" ? (
        <div>
          <form onSubmit={onEmail} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="inv-email" className={fieldLabel}>Email address</label>
              <input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={`${inputClass} w-full`} />
              <p className={helpText}>New people get an email to set up their account and join automatically. If the email already has an account, they&apos;re added right away.</p>
            </div>
            <div>
              <label htmlFor="inv-role" className={fieldLabel}>Role</label>
              <select id="inv-role" value={emailRole} onChange={(e) => setEmailRole(e.target.value as UserRole)} className={`${selectClass} w-full`}>
                {ORG_ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{orgRoleLabel(r)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="inv-committee" className={fieldLabel}>Committee</label>
              <select id="inv-committee" value={emailCommittee} onChange={(e) => setEmailCommittee(e.target.value)} className={`${selectClass} w-full`}>
                <option value="">No committee</option>
                {committees.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {emailNeedsCommittee && <p className="mt-1.5 text-[13px] font-semibold text-red-700">Choose the committee they will lead.</p>}
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy === "email" || !email.trim() || emailNeedsCommittee} className={btnDark}>
                {busy === "email" ? "Sending…" : "Send invite"}
              </button>
            </div>
          </form>

          {invites.length > 0 && (
            <div className="mt-7">
              <h3 className="text-sm font-extrabold">Pending email invites</h3>
              <ul className="mt-3 space-y-2">
                {invites.map((i) => (
                  <li key={i.id} className={`${rowCard} flex items-center justify-between gap-3 border border-neutral-200 text-sm`}>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{i.email}</span>
                      <span className="text-xs text-[#6b6b6b]">
                        {orgRoleLabel(i.role)}{i.committee_id ? ` · ${committeeName(i.committee_id) ?? ""}` : ""} · expires {formatDate(i.expires_at)}
                      </span>
                    </span>
                    <button type="button" disabled={busy === `i-${i.id}`} onClick={() => run(`i-${i.id}`, () => revokeInvite(organizationId, i.id), "Invite cancelled.")} className={btnGhostDanger}>
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div>
          <form onSubmit={onLink} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lk-role" className={fieldLabel}>Role for people who join</label>
              <select id="lk-role" value={linkRole} onChange={(e) => setLinkRole(e.target.value as UserRole)} className={`${selectClass} w-full`}>
                {INVITE_LINK_ROLES.map((r) => <option key={r} value={r}>{orgRoleLabel(r)}</option>)}
              </select>
              <p className={helpText}>Links can&apos;t give Adviser. Use an email invite for that.</p>
            </div>
            <div>
              <label htmlFor="lk-committee" className={fieldLabel}>Committee</label>
              <select id="lk-committee" value={linkCommittee} onChange={(e) => setLinkCommittee(e.target.value)} className={`${selectClass} w-full`}>
                <option value="">No committee</option>
                {committees.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {linkNeedsCommittee && <p className="mt-1.5 text-[13px] font-semibold text-red-700">Choose the committee they will lead.</p>}
            </div>
            <div>
              <label htmlFor="lk-days" className={fieldLabel}>Link works for</label>
              <select id="lk-days" value={days} onChange={(e) => setDays(e.target.value)} className={`${selectClass} w-full`}>
                <option value="1">1 day</option>
                <option value="7">7 days</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
              </select>
            </div>
            <div>
              <label htmlFor="lk-max" className={fieldLabel}>Limit uses (optional)</label>
              <input id="lk-max" type="number" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} placeholder="No limit" className={`${inputClass} w-full`} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="lk-emails" className={fieldLabel}>Email this link to (optional)</label>
              <input id="lk-emails" type="text" value={linkEmails} onChange={(e) => setLinkEmails(e.target.value)} placeholder="name@example.com, another@example.com" className={`${inputClass} w-full`} />
              <p className={helpText}>Works for people who don&apos;t have an account yet. Leave it empty to just copy the link.</p>
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy === "link" || linkNeedsCommittee} className={btnDark}>
                {busy === "link" ? "Creating…" : "Create invite link"}
              </button>
            </div>
          </form>

          {fresh && (
            <div className="mt-5 rounded-2xl border border-[var(--org-accent)] bg-[var(--org-accent-soft)] p-4">
              <p className="text-sm font-bold">Your new link</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input readOnly aria-label="New invite link" value={urlFor(fresh)} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} min-w-0 flex-1`} />
                <button type="button" onClick={() => copy(fresh)} className={`${btnDark} ${btnSmall}`}>
                  {copied === fresh ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}

          {inviteLinks.length > 0 && (
            <div className="mt-7">
              <h3 className="text-sm font-extrabold">Active links</h3>
              <ul className="mt-3 space-y-2">
                {inviteLinks.map((l) => (
                  <li key={l.id} className={`${rowCard} flex flex-wrap items-center justify-between gap-3 border border-neutral-200 text-sm`}>
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {orgRoleLabel(l.role)}{l.committee_id ? ` · ${committeeName(l.committee_id) ?? ""}` : ""}
                      </span>
                      <span className="text-xs text-[#6b6b6b]">
                        {l.uses}{l.max_uses ? ` of ${l.max_uses}` : ""} {l.uses === 1 ? "use" : "uses"} · expires {formatDate(l.expires_at)}
                      </span>
                    </span>
                    <span className="flex gap-2">
                      <button type="button" onClick={() => copy(l.token)} className={`${btnOutline} ${btnSmall}`}>
                        {copied === l.token ? "Copied" : "Copy link"}
                      </button>
                      <button type="button" disabled={busy === `l-${l.id}`} onClick={() => run(`l-${l.id}`, () => revokeInviteLink(organizationId, l.id), "Link revoked.")} className={btnGhostDanger}>
                        Revoke
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
