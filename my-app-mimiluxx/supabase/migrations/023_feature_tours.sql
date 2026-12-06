-- Remembers which guided feature tours a person has finished or skipped
-- (organizations, the org hub, managing the hub, AI task drafts).
-- Run anytime. Safe to re-run. Until it is run, tours still open from their
-- "Take a tour" buttons but never start by themselves.

alter table public.profiles
  add column if not exists tours_seen text[] not null default '{}';
