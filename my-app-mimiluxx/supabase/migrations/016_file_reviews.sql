-- Review decisions on files in members' personal folders. Run AFTER 010_member_files.sql
-- and 015_org_hub.sql. Safe to re-run. Powers the "Review submissions" page and its
-- side-panel previewer (app/orgs/[slug]/folders/[committeeId]/review).
--
-- No row for a file means "pending". A reviewer's decision is one row per file:
--   status    pending | approved | revision_requested
--   feedback  optional note for the member (required in the UI for a revision request)
--
-- Who can WRITE a decision: committee leads of the member's committee and organization
-- leadership (exactly the people who can open the folder, can_access_member_folder from 010)
-- EXCEPT the file's own owner, so nobody reviews their own work. Who can READ it: everyone
-- who can open the folder, which includes the member, so they can see feedback on their files.

-- ---------------------------------------------------------------- helper --

-- May the signed-in person review files in p_owner's personal folder in p_org?
create or replace function public.can_review_member_folder(p_org uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and auth.uid() <> p_owner
     and public.can_access_member_folder(p_org, p_owner);
$$;
grant execute on function public.can_review_member_folder(uuid, uuid) to authenticated;

-- ------------------------------------------------------------------ table --

create table if not exists public.member_file_reviews (
  file_id         uuid primary key references public.member_files(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  owner_id        uuid not null references auth.users(id) on delete cascade,
  status          text not null default 'pending'
                  check (status in ('pending', 'approved', 'revision_requested')),
  feedback        text check (feedback is null or char_length(feedback) <= 1000),
  reviewed_by     uuid references auth.users(id) on delete set null,
  reviewed_at     timestamptz not null default now()
);

create index if not exists member_file_reviews_folder_idx
  on public.member_file_reviews (organization_id, owner_id);

-- The browser can't choose who reviewed or when: the database stamps both.
create or replace function public.member_file_reviews_stamp()
returns trigger language plpgsql as $$
begin
  new.reviewed_by := auth.uid();
  new.reviewed_at := now();
  return new;
end $$;

drop trigger if exists member_file_reviews_stamp_trg on public.member_file_reviews;
create trigger member_file_reviews_stamp_trg
  before insert or update on public.member_file_reviews
  for each row execute function public.member_file_reviews_stamp();

-- A review row must describe the file it points at (same organization and owner).
create or replace function public.member_file_reviews_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.member_files f
    where f.id = new.file_id
      and f.organization_id = new.organization_id
      and f.owner_id = new.owner_id
  ) then
    raise exception 'That file was not found.';
  end if;
  return new;
end $$;

drop trigger if exists member_file_reviews_check_trg on public.member_file_reviews;
create trigger member_file_reviews_check_trg
  before insert or update on public.member_file_reviews
  for each row execute function public.member_file_reviews_check();

-- --------------------------------------------------------------- policies --

alter table public.member_file_reviews enable row level security;

drop policy if exists "reviews visible to folder access" on public.member_file_reviews;
create policy "reviews visible to folder access" on public.member_file_reviews
  for select to authenticated
  using (public.can_access_member_folder(organization_id, owner_id));

drop policy if exists "reviews added by reviewers" on public.member_file_reviews;
create policy "reviews added by reviewers" on public.member_file_reviews
  for insert to authenticated
  with check (public.can_review_member_folder(organization_id, owner_id));

drop policy if exists "reviews changed by reviewers" on public.member_file_reviews;
create policy "reviews changed by reviewers" on public.member_file_reviews
  for update to authenticated
  using (public.can_review_member_folder(organization_id, owner_id))
  with check (public.can_review_member_folder(organization_id, owner_id));

-- No delete policy on purpose: a review disappears only together with its file (cascade).
