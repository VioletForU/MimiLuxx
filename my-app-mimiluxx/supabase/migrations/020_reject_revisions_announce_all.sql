-- 1) File reviews can be REJECTED (not just approved / sent back for revision).
-- 2) Proposals get a REVISION round trip: an approver asks for changes, the author edits and
--    resubmits, and the sign-off chain starts again. Every revision request is kept in a log.
-- 3) App-wide announcements can optionally be emailed to everybody, resumably in batches.
-- Run AFTER 019. Safe to re-run.

-- ------------------------------------------------------------------ helper --
-- Replaces whatever CHECK constraint currently guards a table's `status` column
-- (the original constraint names were not recorded in the migrations).
create or replace function public.__replace_status_check(p_table regclass, p_name text, p_values text[])
returns void language plpgsql as $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = p_table and contype = 'c' and pg_get_constraintdef(oid) ~ '\mstatus\M'
  loop
    execute format('alter table %s drop constraint %I', p_table, c.conname);
  end loop;
  execute format('alter table %s add constraint %I check (status in (%s))', p_table, p_name,
                 (select string_agg(quote_literal(v), ', ') from unnest(p_values) v));
end $$;

-- ------------------------------------------------------ 1) review: rejected --
select public.__replace_status_check('public.member_file_reviews', 'member_file_reviews_status_check',
  array['pending', 'approved', 'revision_requested', 'rejected']);

-- ------------------------------------------------- 2) proposal revisions ----
select public.__replace_status_check('public.proposals', 'proposals_status_check',
  array['pending', 'approved', 'rejected', 'revision_requested']);
select public.__replace_status_check('public.approval_stages', 'approval_stages_status_check',
  array['pending', 'approved', 'rejected', 'revision_requested']);

alter table public.proposals
  add column if not exists revision_count int not null default 0,  -- how many times it was sent back
  add column if not exists resubmitted_at timestamptz;             -- when the author last sent it back for sign-off

-- Each time an approver asks for changes we keep what they asked for (the stage row is
-- reset when the author resubmits, so it can't hold the history).
create table if not exists public.proposal_revision_log (
  id           uuid primary key default gen_random_uuid(),
  proposal_id  uuid not null references public.proposals(id) on delete cascade,
  round        int  not null,                                   -- 1 = first revision request
  stage_order  int  not null,
  approver_role text not null,
  requested_by uuid references auth.users(id) on delete set null,
  feedback     text not null check (char_length(feedback) between 10 and 1000),
  requested_at timestamptz not null default now(),
  resubmitted_at timestamptz,                                    -- set when the author sends it back
  unique (proposal_id, round)
);
create index if not exists proposal_revision_log_proposal_idx on public.proposal_revision_log (proposal_id, round);

alter table public.proposal_revision_log enable row level security;
-- Anyone who can see the proposal can read its history. Writes happen on the server only.
drop policy if exists "revision log: read with the proposal" on public.proposal_revision_log;
create policy "revision log: read with the proposal" on public.proposal_revision_log
  for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));

-- ---------------------------------------------- 3) announce to everybody ----
alter table public.announcements
  add column if not exists email_everyone boolean not null default false, -- app-wide only: also email every user
  add column if not exists email_sent_to  uuid[]  not null default '{}',  -- who was already emailed (resumable)
  add column if not exists email_done_at  timestamptz;                    -- everyone has been emailed

-- Everything that existed before counts as done.
update public.announcements set email_done_at = coalesce(email_notified_at, now()) where email_done_at is null;
