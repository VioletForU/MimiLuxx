-- Email notification triggers: task assignment + deadline reminders, review decisions,
-- important announcements and proposal sign-offs.
-- Run AFTER 013, 014, 016 and 017. Safe to re-run.
--
-- Every column below is a "remember what we already emailed" flag. The server claims
-- a flag BEFORE it sends (an update that only matches while the flag is still empty),
-- so two simultaneous requests or two cron runs can never both send the same email.
-- If a send fails, the server clears the flag again so a later run can retry.

-- ===================================================== tasks: assignment ==
-- A task can be handed to one member of the organization it belongs to.
-- (Tasks only had an owner before; org tasks were simply visible to everyone.)

alter table public.tasks
  add column if not exists assigned_to          uuid references auth.users(id) on delete set null,
  add column if not exists assigned_notified_to uuid,        -- who was last emailed about being assigned
  add column if not exists due_soon_notified_at timestamptz, -- "due soon" reminder sent for the current due date
  add column if not exists overdue_notified_at  timestamptz; -- "overdue" reminder sent for the current due date

create index if not exists tasks_assigned_to_idx on public.tasks (assigned_to) where assigned_to is not null;
-- The reminder job only looks at open tasks that still have an unsent reminder.
create index if not exists tasks_deadline_reminder_idx on public.tasks (due_date)
  where due_date is not null and (due_soon_notified_at is null or overdue_notified_at is null);

-- An assignee must belong to the task's organization (personal tasks cannot be assigned).
create or replace function public.tasks_check_assignee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is null then
    return new;
  end if;
  if new.organization_id is null then
    raise exception 'Only organization tasks can be assigned to someone.';
  end if;
  if not exists (select 1 from public.organization_members m
                 where m.organization_id = new.organization_id and m.user_id = new.assigned_to) then
    raise exception 'That person is not a member of this organization.';
  end if;
  return new;
end $$;

drop trigger if exists tasks_check_assignee_trg on public.tasks;
create trigger tasks_check_assignee_trg before insert or update of assigned_to, organization_id on public.tasks
  for each row execute function public.tasks_check_assignee();

-- A new deadline (or reopening a finished task) starts the reminders over.
create or replace function public.tasks_reset_deadline_flags()
returns trigger language plpgsql as $$
begin
  if new.due_date is distinct from old.due_date
     or (old.status = 'done' and new.status is distinct from 'done') then
    new.due_soon_notified_at := null;
    new.overdue_notified_at := null;
  end if;
  -- Handing the task to someone else makes the next assignment email eligible again.
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is null then
    new.assigned_notified_to := null;
  end if;
  return new;
end $$;

drop trigger if exists tasks_reset_deadline_flags_trg on public.tasks;
create trigger tasks_reset_deadline_flags_trg before update on public.tasks
  for each row execute function public.tasks_reset_deadline_flags();

-- ================================================= file review decisions ==
-- The last decision we emailed for this file. A decision is announced once; saving
-- the same decision again (for example to edit the note) does not send another email.

alter table public.member_file_reviews
  add column if not exists email_notified_status text;

-- =================================================== important announcements
-- Set once the audience has been emailed. Existing announcements are marked as
-- already sent so that deploying this does not email an old announcement to everyone.

alter table public.announcements
  add column if not exists email_notified_at timestamptz;

update public.announcements set email_notified_at = now() where email_notified_at is null;

-- ======================================================== proposal sign-offs ==
-- approval_stages.email_notified_at ... the stage's approvers were told it is their turn.
-- proposals.decision_emailed_status ... the author was told about this final decision.

alter table public.approval_stages
  add column if not exists email_notified_at timestamptz;

alter table public.proposals
  add column if not exists decision_emailed_status text;

-- Proposals that already exist are not re-announced.
update public.approval_stages set email_notified_at = now() where email_notified_at is null;
update public.proposals set decision_emailed_status = status
 where decision_emailed_status is null and status in ('approved', 'rejected');
