-- Who a task is assigned to. Run AFTER 016/017. Safe to re-run.
--
-- tasks.user_id stays the person who CREATED the task. assignee_id is the member who is
-- responsible for doing it. It is optional, and only organization tasks can have one: the
-- assignee must be a member of the task's organization.

alter table public.tasks
  add column if not exists assignee_id uuid references auth.users(id) on delete set null;

create index if not exists tasks_assignee_idx on public.tasks (assignee_id) where assignee_id is not null;

create or replace function public.tasks_check_assignee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is null then
    return new;
  end if;
  if new.organization_id is null then
    -- A personal task that is moved back to "just me" simply loses its assignee.
    new.assignee_id := null;
    return new;
  end if;
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = new.organization_id and m.user_id = new.assignee_id
  ) then
    raise exception 'The assignee must be a member of the organization.';
  end if;
  return new;
end $$;

drop trigger if exists tasks_check_assignee_trg on public.tasks;
create trigger tasks_check_assignee_trg
  before insert or update of assignee_id, organization_id on public.tasks
  for each row execute function public.tasks_check_assignee();
