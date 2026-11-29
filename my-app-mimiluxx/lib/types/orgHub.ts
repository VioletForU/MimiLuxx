import type { UserRole } from "@/lib/types/roles";

/** The customizable part of an organization (columns added by 015_org_hub.sql). */
export type OrgProfile = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  banner_url: string | null;
  logo_url: string | null;
  accent_color: string | null;
};

export type OrgLink = { id: string; label: string; url: string };

export type OrgDeadline = { id: string; title: string; due_date: string };

/** A shareable join link. The token is only ever loaded for managers. */
export type OrgInviteLink = {
  id: string;
  token: string;
  role: UserRole;
  committee_id: string | null;
  max_uses: number | null;
  uses: number;
  created_at: string;
  expires_at: string;
};

/** `message` (optional) replaces the default success text, e.g. to say who the link was emailed to. */
export type InviteLinkResult = { ok: true; token: string; message?: string } | { ok: false; error: string };
