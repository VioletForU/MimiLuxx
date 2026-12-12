-- A task can be assigned to SEVERAL people. Replaces the single tasks.assignee_id of 023
-- (works whether or not 023 was run, and keeps anything it already saved). Run AFTER 017. Safe to re-run.
--
-- tasks.user_id stays the person who CREATED the task. task_assignees lists who is responsible
-- for doing it. Only organization tasks can have assignees, and every assignee must be a
-- member of the task's organization.

create table if not exists public.task_assignees (
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index if not exists task_assignees_user_idx on public.task_assignees (user_id);

alter table public.task_assignees enable row level security;

-- Anyone who can see the task (its owner, or any member of its organization) sees who it is assigned to.
drop policy if exists "assignees visible with the task" on public.task_assignees;
create policy "assignees visible with the task" on public.task_assignees
  for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id));

-- The task's creator and the organization's managers (President, Adviser, Admin) choose who it is assigned to.
drop policy if exists "assignees added by editors" on public.task_assignees;
create policy "assignees added by editors" on public.task_assignees
  for insert to authenticated
  with check (exists (
    select 1 from public.tasks t
    where t.id = task_id
      and (t.user_id = auth.uid() or (t.organization_id is not null and public.is_org_manager(t.organization_id)))
  ));

drop policy if exists "assignees removed by editors" on public.task_assignees;
create policy "assignees removed by editors" on public.task_assignees
  for delete to authenticated
  using (exists (
    select 1 from public.tasks t
    where t.id = task_id
      and (t.user_id = auth.uid() or (t.organization_id is not null and public.is_org_manager(t.organization_id)))
  ));

-- The assignee must belong to the task's organization.
create or replace function public.task_assignees_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  select organization_id into org from public.tasks where id = new.task_id;
  if org is null then
    raise exception 'Only organization tasks can be assigned to someone.';
  end if;
  if not exists (select 1 from public.organization_members m where m.organization_id = org and m.user_id = new.user_id) then
    raise exception 'The assignee must be a member of the organization.';
  end if;
  return new;
end $$;

drop trigger if exists task_assignees_check_trg on public.task_assignees;
create trigger task_assignees_check_trg before insert on public.task_assignees
  for each row execute function public.task_assignees_check();

-- A task that moves to another organization (or back to "just me") loses its assignees.
create or replace function public.tasks_clear_assignees()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.organization_id is distinct from old.organization_id then
    delete from public.task_assignees where task_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists tasks_clear_assignees_trg on public.tasks;
create trigger tasks_clear_assignees_trg after update of organization_id on public.tasks
  for each row execute function public.tasks_clear_assignees();

-- Carry over the single assignee of 023 (if it was run), then remove it.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'tasks' and column_name = 'assignee_id') then
    execute 'insert into public.task_assignees (task_id, user_id)
             select id, assignee_id from public.tasks
             where assignee_id is not null and organization_id is not null
             on conflict do nothing';
    execute 'drop trigger if exists tasks_check_assignee_trg on public.tasks';
    execute 'drop function if exists public.tasks_check_assignee()';
    execute 'alter table public.tasks drop column assignee_id';
  end if;
end $$;
