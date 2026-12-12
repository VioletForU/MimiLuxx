-- Proposal workflow, done properly. Run AFTER 001–020. Safe to re-run.
--
-- What this fixes:
--   * proposals / approval_stages were never in a migration. They are created here if
--     missing, and given the columns they were missing if they already exist.
--   * Proposals belong to an ORGANIZATION (and usually a COMMITTEE). Approvers are checked
--     against that organization's roles (organization_members / committee_memberships),
--     not the global profiles.role. A Committee Head only decides for their own committee.
--   * Nobody can write to these tables directly any more. Every change goes through a
--     function below, which runs as ONE transaction:
--        submit_proposal          create the proposal and its whole chain, or nothing
--        decide_proposal_stage    approve / reject; locks the row so two clicks can't both win
--        resubmit_proposal        a rejected proposal goes back to stage 1 as a new revision
--        proposal_overdue_sweep   reminders for stages past their time limit
--   * Backup approvers, so a proposal can't wait forever:
--        - at submission, a stage whose role nobody holds is replaced
--          (no Committee Head -> that stage is skipped; no President <-> Adviser)
--        - while waiting, if the role holder leaves OR the stage passes its time limit,
--          the backup role may decide it: Committee Head -> President,
--          President -> Adviser, Adviser -> President.
--   * Every decision is kept in proposal_events, so a resubmitted proposal keeps its history.
--
-- Change the routing in ONE place: public.proposal_chain_for() below.

begin;

-- ------------------------------------------------------------------ tables --

create table if not exists public.proposals (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  description   text,
  submitted_by  uuid not null references auth.users(id) on delete cascade,
  status        text not null default 'pending',
  current_stage integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.proposals
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade,
  add column if not exists committee_id    uuid references public.committees(id) on delete set null,
  add column if not exists revision        integer not null default 1,
  add column if not exists submitted_at    timestamptz not null default now();

create table if not exists public.approval_stages (
  id            uuid primary key default gen_random_uuid(),
  proposal_id   uuid not null references public.proposals(id) on delete cascade,
  stage_order   integer not null,
  approver_role text not null,
  status        text not null default 'pending',
  approved_by   uuid references auth.users(id) on delete set null,
  approved_at   timestamptz
);

alter table public.approval_stages
  add column if not exists rejection_reason text,
  add column if not exists started_at       timestamptz,      -- when this stage began waiting
  add column if not exists last_reminded_at timestamptz,      -- for repeat reminders
  add column if not exists decided_as       text;             -- 'holder' or 'backup'

create index if not exists proposals_org_idx       on public.proposals (organization_id, status);
create index if not exists proposals_submitter_idx on public.proposals (submitted_by);
create unique index if not exists approval_stages_order_uq on public.approval_stages (proposal_id, stage_order);

-- Status values (drop any older version of these checks first).
alter table public.proposals drop constraint if exists proposals_status_check;
alter table public.proposals add constraint proposals_status_check
  check (status in ('pending','approved','rejected')) not valid;  -- not valid: old rows aren't re-checked
alter table public.approval_stages drop constraint if exists approval_stages_status_check;
alter table public.approval_stages add constraint approval_stages_status_check
  check (status in ('pending','approved','rejected')) not valid;

-- History: one row per submit / decision / resubmit.
create table if not exists public.proposal_events (
  id          uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  revision    integer not null,
  stage_order integer,
  actor_id    uuid references auth.users(id) on delete set null,
  action      text not null check (action in ('submitted','approved','rejected','resubmitted')),
  as_role     text,
  reason      text,
  created_at  timestamptz not null default now()
);
create index if not exists proposal_events_idx on public.proposal_events (proposal_id, created_at);

-- --------------------------------------------------------- legacy backfill --

-- Old proposals had no organization. Give them the submitter's organization when the
-- submitter belongs to exactly one; the rest stay null (only the submitter and an app
-- Admin can see those, and only an app Admin can decide them).
update public.proposals p
   set organization_id = m.organization_id
  from (select user_id, min(organization_id::text)::uuid as organization_id
          from public.organization_members group by user_id having count(*) = 1) m
 where p.organization_id is null and m.user_id = p.submitted_by;

-- When each existing stage started waiting.
update public.approval_stages s
   set started_at = case
         when s.stage_order = 1 then (select p.created_at from public.proposals p where p.id = s.proposal_id)
         else (select prev.approved_at from public.approval_stages prev
                where prev.proposal_id = s.proposal_id and prev.stage_order = s.stage_order - 1)
       end
 where s.started_at is null;

-- Time limits for every role that can sign (the overdue page edits these rows).
insert into public.approval_time_limits (role, enabled, amount, unit, repeat_hours) values
  ('Committee Head', true, 2, 'days', 24),
  ('President',      true, 3, 'days', 24),
  ('Adviser',        true, 3, 'days', 24)
on conflict (role) do nothing;

-- ------------------------------------------------------------------ helpers --

-- The signed-in person's role in an organization (null if not a member).
create or replace function public.org_role_of(p_org uuid, p_user uuid default auth.uid())
returns text language sql stable security definer set search_path = public as $$
  select role from public.organization_members
   where organization_id = p_org and user_id = p_user
   limit 1;
$$;

-- People who currently hold `p_role` for a proposal's scope.
-- Committee Head means the head of THAT committee; other roles are organization-wide.
create or replace function public.stage_role_holders(p_org uuid, p_committee uuid, p_role text)
returns table (user_id uuid) language sql stable security definer set search_path = public as $$
  select cm.user_id
    from public.committee_memberships cm
   where p_role = 'Committee Head' and cm.committee_id = p_committee and cm.is_head
  union
  select m.user_id
    from public.organization_members m
   where p_role <> 'Committee Head' and m.organization_id = p_org and m.role = p_role;
$$;

-- Who may step in when the stage's own role is missing or too slow.
create or replace function public.backup_role_for(p_role text)
returns text language sql immutable as $$
  select case p_role
           when 'Committee Head' then 'President'
           when 'President'      then 'Adviser'
           when 'Adviser'        then 'President'
         end;
$$;

-- The time limit for a role, or null when there is none / it is switched off.
create or replace function public.stage_time_limit(p_role text)
returns interval language sql stable security definer set search_path = public as $$
  select case when l.enabled then
           case l.unit when 'hours' then make_interval(hours => l.amount)
                       else make_interval(days => l.amount) end
         end
    from public.approval_time_limits l where l.role = p_role;
$$;

-- Default routing: which roles sign, in order, for a submitter's organization role.
-- A submitter never reviews their own proposal. Edit this to change the chain.
create or replace function public.proposal_chain_for(p_submitter_role text)
returns text[] language sql immutable as $$
  select case p_submitter_role
           when 'Member'         then array['Committee Head','President']
           when 'Committee Head' then array['President']
           when 'Vice President' then array['President']
           when 'Secretary'      then array['President']
           when 'President'      then array['Adviser']
           when 'Adviser'        then array['President']
           else array['Committee Head','President']
         end;
$$;

-- Can the signed-in person decide this stage right now? Returns 'holder', 'backup' or null.
create or replace function public.stage_actor_kind(p_stage uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  s public.approval_stages;
  p public.proposals;
  v_backup text;
  v_limit interval;
begin
  select * into s from public.approval_stages where id = p_stage;
  if not found then return null; end if;
  select * into p from public.proposals where id = s.proposal_id;
  if p.status <> 'pending' or s.status <> 'pending' then return null; end if;

  -- Only the first pending stage is active.
  if exists (select 1 from public.approval_stages
              where proposal_id = p.id and status = 'pending' and stage_order < s.stage_order) then
    return null;
  end if;

  if auth.uid() is null or auth.uid() = p.submitted_by then return null; end if;

  -- Legacy proposal with no organization: only an app Admin can clear it.
  if p.organization_id is null then
    return case when public.is_app_admin() then 'backup' end;
  end if;

  if exists (select 1 from public.stage_role_holders(p.organization_id, p.committee_id, s.approver_role) h
              where h.user_id = auth.uid()) then
    return 'holder';
  end if;

  -- Backup: the role has nobody in it any more, or the stage is past its time limit.
  v_backup := public.backup_role_for(s.approver_role);
  v_limit  := public.stage_time_limit(s.approver_role);
  if v_backup is not null
     and public.org_role_of(p.organization_id) = v_backup
     and ( not exists (select 1 from public.stage_role_holders(p.organization_id, p.committee_id, s.approver_role)
                        where user_id <> p.submitted_by)
           or (v_limit is not null and coalesce(s.started_at, p.submitted_at) + v_limit < now()) ) then
    return 'backup';
  end if;

  return null;
end;
$$;

-- In-app notification helper.
create or replace function public.notify_users(p_users uuid[], p_type text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, link)
  select distinct u, p_type, p_title, p_body, p_link from unnest(p_users) as u where u is not null;
$$;

-- Tell whoever must act on the active stage that it is their turn.
create or replace function public.notify_active_stage(p_proposal uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.proposals;
  s public.approval_stages;
begin
  select * into p from public.proposals where id = p_proposal;
  select * into s from public.approval_stages
   where proposal_id = p_proposal and status = 'pending' order by stage_order limit 1;
  if not found then return; end if;
  perform public.notify_users(
    array(select user_id from public.stage_role_holders(p.organization_id, p.committee_id, s.approver_role)
           where user_id <> p.submitted_by),
    'proposal_waiting',
    'A proposal needs your sign-off',
    format('"%s" is waiting on you (%s, stage %s).', p.title, s.approver_role, s.stage_order),
    '/proposals/' || p.id);
end;
$$;

-- ---------------------------------------------------------------- actions --

-- Create a proposal and its full approval chain in one go. Returns the new id.
create or replace function public.submit_proposal(
  p_org uuid, p_committee uuid, p_title text, p_description text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role   text;
  v_chain  text[];
  v_final  text[] := '{}';
  v_r      text;
  v_alt    text;
  v_id     uuid;
  v_title  text := btrim(coalesce(p_title, ''));
  i        integer;
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if v_title = '' or char_length(v_title) > 150 then
    raise exception 'Give the proposal a title (up to 150 characters).' using errcode = '22023';
  end if;

  v_role := public.org_role_of(p_org);
  if v_role is null then
    raise exception 'You are not a member of that organization.' using errcode = '42501';
  end if;

  -- The committee must be in this organization, and a Member/Committee Head must belong to it.
  if p_committee is not null then
    if not exists (select 1 from public.committees where id = p_committee and organization_id = p_org) then
      raise exception 'That committee is not in this organization.' using errcode = '22023';
    end if;
    if v_role in ('Member','Committee Head')
       and not exists (select 1 from public.committee_memberships
                        where committee_id = p_committee and user_id = auth.uid()) then
      raise exception 'You can only submit for a committee you belong to.' using errcode = '42501';
    end if;
  end if;

  -- Build the chain, swapping in backups for roles nobody holds.
  v_chain := public.proposal_chain_for(v_role);
  foreach v_r in array v_chain loop
    if v_r = 'Committee Head' and (p_committee is null or not exists (
         select 1 from public.stage_role_holders(p_org, p_committee, v_r) where user_id <> auth.uid())) then
      continue;  -- no committee head to ask: go straight to the next stage
    end if;
    if not exists (select 1 from public.stage_role_holders(p_org, p_committee, v_r) where user_id <> auth.uid()) then
      v_alt := public.backup_role_for(v_r);
      if v_alt is not null and v_alt <> v_role
         and exists (select 1 from public.stage_role_holders(p_org, p_committee, v_alt) where user_id <> auth.uid()) then
        v_r := v_alt;
      else
        raise exception 'Nobody in this organization can sign off as % yet. Ask your organization''s managers to assign one.', v_r
          using errcode = 'P0001';
      end if;
    end if;
    if not (v_r = any(v_final)) then v_final := v_final || v_r; end if;
  end loop;

  if array_length(v_final, 1) is null then
    raise exception 'This organization has no one who can approve proposals yet.' using errcode = 'P0001';
  end if;

  insert into public.proposals (title, description, submitted_by, organization_id, committee_id,
                                status, current_stage, revision, submitted_at)
  values (v_title, nullif(btrim(coalesce(p_description, '')), ''), auth.uid(), p_org, p_committee,
          'pending', 1, 1, now())
  returning id into v_id;

  for i in 1 .. array_length(v_final, 1) loop
    insert into public.approval_stages (proposal_id, stage_order, approver_role, status, started_at)
    values (v_id, i, v_final[i], 'pending', case when i = 1 then now() end);
  end loop;

  insert into public.proposal_events (proposal_id, revision, actor_id, action, as_role)
  values (v_id, 1, auth.uid(), 'submitted', v_role);

  perform public.notify_active_stage(v_id);
  return v_id;
end;
$$;

-- Approve or reject the active stage. One transaction; the proposal row is locked first,
-- so two simultaneous clicks are handled one after the other and the second one fails.
create or replace function public.decide_proposal_stage(p_stage uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  s        public.approval_stages;
  p        public.proposals;
  v_kind   text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_next   public.approval_stages;
begin
  if p_action not in ('approve','reject') then
    raise exception 'action must be approve or reject' using errcode = '22023';
  end if;

  select * into s from public.approval_stages where id = p_stage;
  if not found then raise exception 'Stage not found' using errcode = 'P0002'; end if;

  select * into p from public.proposals where id = s.proposal_id for update;   -- the lock
  select * into s from public.approval_stages where id = p_stage;               -- re-read after the lock

  v_kind := public.stage_actor_kind(p_stage);
  if v_kind is null then
    if s.status <> 'pending' or p.status <> 'pending' then
      raise exception 'This stage was already decided. Refresh to see the latest.' using errcode = 'P0003';
    end if;
    raise exception 'You are not the signatory for this stage.' using errcode = '42501';
  end if;

  if p_action = 'reject' and char_length(v_reason) < 10 then
    raise exception 'Please give a reason of at least 10 characters.' using errcode = '22023';
  end if;

  update public.approval_stages
     set status = case p_action when 'approve' then 'approved' else 'rejected' end,
         approved_by = auth.uid(),
         approved_at = now(),
         rejection_reason = case when p_action = 'reject' then left(v_reason, 300) end,
         decided_as = v_kind
   where id = p_stage and status = 'pending';
  if not found then
    raise exception 'This stage was already decided. Refresh to see the latest.' using errcode = 'P0003';
  end if;

  insert into public.proposal_events (proposal_id, revision, stage_order, actor_id, action, as_role, reason)
  values (p.id, p.revision, s.stage_order, auth.uid(),
          case p_action when 'approve' then 'approved' else 'rejected' end,
          case when v_kind = 'holder' then s.approver_role
               else coalesce(public.org_role_of(p.organization_id), 'Admin') || ' (backup)' end,
          nullif(v_reason, ''));

  if p_action = 'reject' then
    update public.proposals set status = 'rejected', updated_at = now() where id = p.id;
    perform public.notify_users(array[p.submitted_by], 'proposal_rejected',
      'Your proposal was rejected',
      format('"%s" was rejected at stage %s: %s. You can edit it and resubmit.', p.title, s.stage_order, left(v_reason, 200)),
      '/proposals/' || p.id);
    return;
  end if;

  select * into v_next from public.approval_stages
   where proposal_id = p.id and status = 'pending' order by stage_order limit 1;

  if not found then
    update public.proposals set status = 'approved', current_stage = s.stage_order, updated_at = now()
     where id = p.id;
    perform public.notify_users(array[p.submitted_by], 'proposal_approved',
      'Your proposal was approved', format('Every stage signed off on "%s".', p.title),
      '/proposals/' || p.id);
  else
    update public.approval_stages set started_at = now() where id = v_next.id;
    update public.proposals set current_stage = v_next.stage_order, updated_at = now() where id = p.id;
    perform public.notify_active_stage(p.id);
  end if;
end;
$$;

-- Send a rejected proposal back through the chain as a new revision (the history stays).
create or replace function public.resubmit_proposal(p_id uuid, p_title text, p_description text)
returns void language plpgsql security definer set search_path = public as $$
declare
  p       public.proposals;
  v_title text := btrim(coalesce(p_title, ''));
begin
  select * into p from public.proposals where id = p_id for update;
  if not found or p.submitted_by <> auth.uid() then
    raise exception 'Proposal not found' using errcode = 'P0002';
  end if;
  if p.status <> 'rejected' then
    raise exception 'Only a rejected proposal can be resubmitted.' using errcode = 'P0003';
  end if;
  if v_title = '' or char_length(v_title) > 150 then
    raise exception 'Give the proposal a title (up to 150 characters).' using errcode = '22023';
  end if;

  update public.proposals
     set title = v_title,
         description = nullif(btrim(coalesce(p_description, '')), ''),
         status = 'pending', current_stage = 1, revision = p.revision + 1,
         submitted_at = now(), updated_at = now()
   where id = p_id;

  update public.approval_stages
     set status = 'pending', approved_by = null, approved_at = null, rejection_reason = null,
         decided_as = null, last_reminded_at = null,
         started_at = case when stage_order = 1 then now() end
   where proposal_id = p_id;

  insert into public.proposal_events (proposal_id, revision, actor_id, action)
  values (p_id, p.revision + 1, auth.uid(), 'resubmitted');

  perform public.notify_active_stage(p_id);
end;
$$;

-- Remind approvers of stages past their limit, and alert the backup role. Run from the
-- cron route (service role) or by an org manager / app Admin ("Run check now").
-- Returns one row per reminder sent, for the email step.
create or replace function public.proposal_overdue_sweep()
returns table (user_id uuid, proposal_id uuid, proposal_title text, approver_role text,
               waiting interval, is_backup boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is not null and not (
       public.is_app_admin()
       or exists (select 1 from public.organization_members
                   where organization_members.user_id = auth.uid() and role in ('President','Adviser'))) then
    raise exception 'Only an Admin, President or Adviser can run the overdue check.' using errcode = '42501';
  end if;

  return query
  with active as (
    select s.*, p.title, p.organization_id, p.committee_id, p.submitted_by,
           coalesce(s.started_at, p.submitted_at) as since,
           public.stage_time_limit(s.approver_role) as lim,
           coalesce(l.repeat_hours, 0) as repeat_hours
      from public.approval_stages s
      join public.proposals p on p.id = s.proposal_id
      left join public.approval_time_limits l on l.role = s.approver_role
     where p.status = 'pending' and s.status = 'pending' and p.organization_id is not null
       and not exists (select 1 from public.approval_stages e
                        where e.proposal_id = s.proposal_id and e.status = 'pending'
                          and e.stage_order < s.stage_order)
  ),
  due as (
    select a.* from active a
     where a.lim is not null and a.since + a.lim < now()
       and ( a.last_reminded_at is null
             or (a.repeat_hours > 0 and a.last_reminded_at + make_interval(hours => a.repeat_hours) < now()) )
  ),
  marked as (
    update public.approval_stages s set last_reminded_at = now()
      from due d where s.id = d.id
    returning s.id
  ),
  recipients as (
    select h.user_id, d.proposal_id, d.title, d.approver_role, now() - d.since as waiting, false as is_backup
      from due d cross join lateral public.stage_role_holders(d.organization_id, d.committee_id, d.approver_role) h
     where h.user_id <> d.submitted_by
    union
    select m.user_id, d.proposal_id, d.title, d.approver_role, now() - d.since, true
      from due d join public.organization_members m
        on m.organization_id = d.organization_id and m.role = public.backup_role_for(d.approver_role)
     where m.user_id <> d.submitted_by
  ),
  sent as (
    insert into public.notifications (user_id, type, title, body, link)
    select r.user_id,
           'proposal_overdue',
           case when r.is_backup then 'An overdue proposal can use your sign-off'
                else 'A proposal is overdue for your sign-off' end,
           case when r.is_backup
                then format('"%s" has waited %s for the %s. As backup, you can now decide it.',
                            r.title, justify_interval(date_trunc('hour', r.waiting)), r.approver_role)
                else format('"%s" has waited %s for your sign-off.',
                            r.title, justify_interval(date_trunc('hour', r.waiting))) end,
           '/proposals/' || r.proposal_id
      from recipients r
    returning 1
  )
  select r.user_id, r.proposal_id, r.title, r.approver_role, r.waiting, r.is_backup
    from recipients r
   where (select count(*) from marked) >= 0 and (select count(*) from sent) >= 0;
end;
$$;

-- -------------------------------------------------------------- security --

alter table public.proposals       enable row level security;
alter table public.approval_stages enable row level security;
alter table public.proposal_events enable row level security;

-- Who can SEE a proposal: the submitter, the organization's leadership, the head of its
-- committee, anyone who can currently act on it, and an app Admin.
create or replace function public.can_view_proposal(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.proposals p
     where p.id = p_id
       and ( p.submitted_by = auth.uid()
             or public.is_app_admin()
             or (p.organization_id is not null and public.is_org_leadership(p.organization_id))
             or (p.committee_id is not null and public.is_committee_head(p.committee_id))
             or exists (select 1 from public.approval_stages s
                         where s.proposal_id = p.id and public.stage_actor_kind(s.id) is not null) ));
$$;

do $$
declare r record;
begin
  -- Drop every old policy on these tables (whatever they were called).
  for r in select policyname, tablename from pg_policies
            where schemaname = 'public' and tablename in ('proposals','approval_stages','proposal_events') loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "proposals visible to people involved" on public.proposals
  for select to authenticated using (public.can_view_proposal(id));
create policy "stages visible with their proposal" on public.approval_stages
  for select to authenticated using (public.can_view_proposal(proposal_id));
create policy "events visible with their proposal" on public.proposal_events
  for select to authenticated using (public.can_view_proposal(proposal_id));

-- No insert/update/delete policies: writes only happen inside the functions above.
revoke insert, update, delete on public.proposals, public.approval_stages, public.proposal_events
  from anon, authenticated;

revoke all on function public.submit_proposal(uuid, uuid, text, text)        from public, anon;
revoke all on function public.decide_proposal_stage(uuid, text, text)        from public, anon;
revoke all on function public.resubmit_proposal(uuid, text, text)            from public, anon;
revoke all on function public.proposal_overdue_sweep()                       from public, anon;
revoke all on function public.notify_users(uuid[], text, text, text, text)   from public, anon, authenticated;
revoke all on function public.notify_active_stage(uuid)                      from public, anon, authenticated;
grant execute on function public.submit_proposal(uuid, uuid, text, text)     to authenticated;
grant execute on function public.decide_proposal_stage(uuid, text, text)     to authenticated;
grant execute on function public.resubmit_proposal(uuid, text, text)         to authenticated;
grant execute on function public.proposal_overdue_sweep()                    to authenticated, service_role;
grant execute on function public.stage_actor_kind(uuid)                      to authenticated;
grant execute on function public.can_view_proposal(uuid)                     to authenticated;
grant execute on function public.org_role_of(uuid, uuid)                     to authenticated;

commit;
