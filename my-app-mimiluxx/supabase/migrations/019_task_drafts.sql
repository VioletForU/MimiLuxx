create table if not exists public.task_draft_batches (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  submitted_by     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  transcript_hash  text not null check (transcript_hash ~ '^[0-9a-f]{64}$'),
  transcript_chars integer not null check (transcript_chars between 1 and 20000),
  model            text not null check (char_length(model) between 1 and 80),
  created_at       timestamptz not null default now(),
  unique (submitted_by, organization_id, transcript_hash)
);

create table if not exists public.task_drafts (
  id                     uuid primary key default gen_random_uuid(),
  batch_id               uuid not null references public.task_draft_batches(id) on delete cascade,
  organization_id        uuid not null references public.organizations(id) on delete cascade,
  submitted_by           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title                  text not null check (char_length(btrim(title)) between 1 and 120),
  description            text not null default '' check (char_length(description) <= 1000),
  priority               text not null default 'normal'
                           check (priority in ('critical','high','normal','low')),
  suggested_committee_id uuid references public.committees(id) on delete set null,
  suggested_assignee_id  uuid references auth.users(id) on delete set null,
  needs_assignee         boolean generated always as (suggested_assignee_id is null) stored,
  source_quote           text check (source_quote is null or char_length(source_quote) <= 300),
  status                 text not null default 'pending review'
                           check (status in ('pending review','approved','rejected')),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index if not exists task_drafts_owner_idx
  on public.task_drafts (submitted_by, organization_id, created_at desc);
create index if not exists task_drafts_batch_idx on public.task_drafts (batch_id);

-- Integrity: assignees/committees must belong to the draft's organization.
create or replace function public.validate_task_draft()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (
       new.organization_id <> old.organization_id
    or new.batch_id        <> old.batch_id
    or new.submitted_by    <> old.submitted_by) then
    raise exception 'Draft ownership cannot be changed' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' and not exists (
    select 1 from public.task_draft_batches b
    where b.id = new.batch_id
      and b.organization_id = new.organization_id
      and b.submitted_by = new.submitted_by
  ) then
    raise exception 'Draft does not match its batch' using errcode = '23514';
  end if;

  if (tg_op = 'INSERT'
      or new.suggested_committee_id is distinct from old.suggested_committee_id)
     and new.suggested_committee_id is not null
     and not exists (
       select 1 from public.committees c
       where c.id = new.suggested_committee_id
         and c.organization_id = new.organization_id
     ) then
    raise exception 'Committee is not part of this organization' using errcode = '23514';
  end if;

  if (tg_op = 'INSERT'
      or new.suggested_assignee_id is distinct from old.suggested_assignee_id)
     and new.suggested_assignee_id is not null
     and not exists (
       select 1 from public.organization_members m
       where m.user_id = new.suggested_assignee_id
         and m.organization_id = new.organization_id
     ) then
    raise exception 'Assignee is not a member of this organization' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists task_drafts_validate on public.task_drafts;
create trigger task_drafts_validate
  before insert or update on public.task_drafts
  for each row execute function public.validate_task_draft();

-- Row level security: only the person who submitted the transcript.
alter table public.task_draft_batches enable row level security;
alter table public.task_drafts        enable row level security;

revoke all on public.task_draft_batches from anon;
revoke all on public.task_drafts        from anon;

drop policy if exists "batches owner read"   on public.task_draft_batches;
drop policy if exists "batches owner insert" on public.task_draft_batches;
drop policy if exists "batches owner delete" on public.task_draft_batches;
drop policy if exists "drafts owner read"    on public.task_drafts;
drop policy if exists "drafts owner insert"  on public.task_drafts;
drop policy if exists "drafts owner update"  on public.task_drafts;
drop policy if exists "drafts owner delete"  on public.task_drafts;

create policy "batches owner read" on public.task_draft_batches
  for select to authenticated
  using (submitted_by = auth.uid()
         and (public.is_org_member(organization_id) or public.is_app_admin()));

create policy "batches owner insert" on public.task_draft_batches
  for insert to authenticated
  with check (submitted_by = auth.uid()
              and (public.is_org_member(organization_id) or public.is_app_admin()));

-- A batch can only be removed while nothing in it has been reviewed.
create policy "batches owner delete" on public.task_draft_batches
  for delete to authenticated
  using (submitted_by = auth.uid()
         and not exists (select 1 from public.task_drafts d
                         where d.batch_id = task_draft_batches.id
                           and d.status <> 'pending review'));

create policy "drafts owner read" on public.task_drafts
  for select to authenticated
  using (submitted_by = auth.uid()
         and (public.is_org_member(organization_id) or public.is_app_admin()));

create policy "drafts owner insert" on public.task_drafts
  for insert to authenticated
  with check (submitted_by = auth.uid()
              and status = 'pending review'
              and (public.is_org_member(organization_id) or public.is_app_admin()));

create policy "drafts owner update" on public.task_drafts
  for update to authenticated
  using (submitted_by = auth.uid() and status = 'pending review')
  with check (submitted_by = auth.uid() and status = 'pending review');

create policy "drafts owner delete" on public.task_drafts
  for delete to authenticated
  using (submitted_by = auth.uid() and status = 'pending review');

create or replace function public.create_task_draft_batch(
  p_org uuid, p_hash text, p_chars integer, p_model text, p_items jsonb
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_batch uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 20 then
    raise exception 'At most 20 drafts per batch' using errcode = '22023';
  end if;

  insert into public.task_draft_batches
    (organization_id, submitted_by, transcript_hash, transcript_chars, model)
  values (p_org, auth.uid(), p_hash, p_chars, p_model)
  returning id into v_batch;

  insert into public.task_drafts
    (batch_id, organization_id, submitted_by, title, description, priority,
     suggested_committee_id, suggested_assignee_id, source_quote)
  select v_batch, p_org, auth.uid(),
         i.title, coalesce(i.description, ''), coalesce(i.priority, 'normal'),
         i.committee_id, i.assignee_id, i.source_quote
  from jsonb_to_recordset(p_items) as i(
    title text, description text, priority text,
    committee_id uuid, assignee_id uuid, source_quote text
  );

  return v_batch;
end;
$$;

revoke all on function public.create_task_draft_batch(uuid, text, integer, text, jsonb)
  from public, anon;
grant execute on function public.create_task_draft_batch(uuid, text, integer, text, jsonb)
  to authenticated;