-- 1) A member can belong to SEVERAL committees of the same organization, and lead
--    some of them. 2) A task can belong to an organization instead of just one person.
-- Run AFTER 008, 010, 014 and 015. Safe to re-run.
--
-- ============================== PART 1: committees ==========================
--
-- Source of truth is the new table committee_memberships: one row per (member,
-- committee), with is_head set for the committee's head. A committee has at most one
-- head; a person can head several committees.
--
-- organization_members.committee_id is kept as the member's PRIMARY committee (the
-- one they head, otherwise the one they joined first). It is maintained by triggers,
-- never written by the app, so older code that only knows one committee (the folder
-- notification trigger, claim_my_invites, redeem_invite_link) keeps working.
-- organization_members.role flips between 'Member' and 'Committee Head' by itself
-- depending on whether the person heads any committee. Other roles are left alone.

create table if not exists public.committee_memberships (
  member_id       uuid not null references public.organization_members(id) on delete cascade,
  committee_id    uuid not null references public.committees(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  is_head         boolean not null default false,
  created_at      timestamptz not null default now(),
  primary key (member_id, committee_id)
);
create index if not exists committee_memberships_committee_idx on public.committee_memberships (committee_id);
create index if not exists committee_memberships_user_idx on public.committee_memberships (user_id, organization_id);
create unique index if not exists committee_memberships_one_head
  on public.committee_memberships (committee_id) where is_head;

-- Fill organization_id / user_id from the member and make sure the committee is in
-- the same organization, so a row can never link across organizations.
create or replace function public.committee_memberships_fill()
returns trigger language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select organization_id, user_id into m from public.organization_members where id = new.member_id;
  if not found then
    raise exception 'That member does not exist.';
  end if;
  if not exists (select 1 from public.committees where id = new.committee_id and organization_id = m.organization_id) then
    raise exception 'That committee belongs to a different organization.';
  end if;
  new.organization_id := m.organization_id;
  new.user_id := m.user_id;
  return new;
end $$;

drop trigger if exists committee_memberships_fill_trg on public.committee_memberships;
create trigger committee_memberships_fill_trg before insert on public.committee_memberships
  for each row execute function public.committee_memberships_fill();

create or replace function public.committee_memberships_lock()
returns trigger language plpgsql as $$
begin
  if new.member_id <> old.member_id or new.committee_id <> old.committee_id then
    raise exception 'A committee membership cannot be moved. Remove it and add a new one.';
  end if;
  return new;
end $$;

drop trigger if exists committee_memberships_lock_trg on public.committee_memberships;
create trigger committee_memberships_lock_trg before update on public.committee_memberships
  for each row execute function public.committee_memberships_lock();

-- Recompute the derived columns of one member.
create or replace function public.sync_member_committees(p_member uuid)
returns void language sql security definer set search_path = public as $$
  update public.organization_members m
     set committee_id = (select cm.committee_id from public.committee_memberships cm
                         where cm.member_id = m.id
                         order by cm.is_head desc, cm.created_at asc limit 1),
         role = case
                  when m.role in ('Member', 'Committee Head') then
                    case when exists (select 1 from public.committee_memberships cm
                                      where cm.member_id = m.id and cm.is_head)
                         then 'Committee Head' else 'Member' end
                  else m.role
                end
   where m.id = p_member;
$$;

create or replace function public.committee_memberships_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_member_committees(case when tg_op = 'DELETE' then old.member_id else new.member_id end);
  return null;
end $$;

drop trigger if exists committee_memberships_sync_trg on public.committee_memberships;
create trigger committee_memberships_sync_trg after insert or update or delete on public.committee_memberships
  for each row execute function public.committee_memberships_sync();

-- A new member created with a committee (invite, invite link, president setup) gets
-- the matching membership row. If that committee already has a head, they join as a
-- plain member instead of a second head.
create or replace function public.members_seed_committee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.committee_id is not null then
    insert into public.committee_memberships (member_id, committee_id, is_head)
    values (new.id, new.committee_id,
            new.role = 'Committee Head'
            and not exists (select 1 from public.committee_memberships
                            where committee_id = new.committee_id and is_head))
    on conflict do nothing;
  end if;
  return null;
end $$;

drop trigger if exists members_seed_committee_trg on public.organization_members;
create trigger members_seed_committee_trg after insert on public.organization_members
  for each row execute function public.members_seed_committee();

-- committee_id is derived now: the app must go through committee_memberships.
-- (Clearing it to null is allowed: the "on delete set null" of the committee link
-- and set_org_president() do that.)
create or replace function public.members_committee_guard()
returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() = 1 and auth.uid() is not null
     and new.committee_id is not null
     and new.committee_id is distinct from old.committee_id then
    raise exception 'Committees are managed through committee_memberships.';
  end if;
  return new;
end $$;

drop trigger if exists members_committee_guard_trg on public.organization_members;
create trigger members_committee_guard_trg before update on public.organization_members
  for each row execute function public.members_committee_guard();

-- Bring existing data over: one membership per member that has a committee. If a
-- committee somehow has several heads, the earliest stays head and the sync turns
-- the others back into Members.
insert into public.committee_memberships (member_id, committee_id, is_head)
select x.id, x.committee_id, (x.role = 'Committee Head' and x.rn = 1)
from (
  select m.id, m.committee_id, m.role,
         row_number() over (partition by m.committee_id
                            order by (m.role = 'Committee Head') desc, m.created_at) as rn
  from public.organization_members m
  where m.committee_id is not null
) x
on conflict do nothing;

-- ---------------------------------------------------------------- helpers --

create or replace function public.member_role_of(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.organization_members where id = p_member;
$$;
grant execute on function public.member_role_of(uuid) to authenticated;

-- Does the signed-in person head this committee? (Replaces the single-committee version from 015.)
create or replace function public.is_committee_head(p_committee uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_committee is not null
     and exists (select 1 from public.committee_memberships
                 where committee_id = p_committee and user_id = auth.uid() and is_head);
$$;

-- Can the signed-in person open p_owner's personal folder in p_org? Leadership, the
-- owner, or the head of ANY committee the owner belongs to.
create or replace function public.can_access_member_folder(p_org uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_org is not null and p_owner is not null and (
    public.is_org_leadership(p_org)
    or (auth.uid() = p_owner and public.is_org_member(p_org))
    or exists (
      select 1
      from public.committee_memberships led
      join public.committee_memberships owned on owned.committee_id = led.committee_id
      where led.organization_id = p_org
        and led.user_id = auth.uid() and led.is_head
        and owned.user_id = p_owner
    )
  );
$$;

-- ------------------------------------------------------------------- RLS --

alter table public.committee_memberships enable row level security;

drop policy if exists "committee memberships readable" on public.committee_memberships;
create policy "committee memberships readable" on public.committee_memberships
  for select to authenticated
  using (public.is_org_member(organization_id) or public.is_app_admin());

drop policy if exists "managers manage committee memberships" on public.committee_memberships;
create policy "managers manage committee memberships" on public.committee_memberships
  for all to authenticated
  using (public.is_org_manager(organization_id))
  with check (public.is_org_manager(organization_id));

-- A committee head can add people to, and remove people from, their own committee,
-- but can't make anyone head and can't remove the head.
drop policy if exists "heads add to their committee" on public.committee_memberships;
create policy "heads add to their committee" on public.committee_memberships
  for insert to authenticated
  with check (
    not is_head
    and public.is_committee_head(committee_id)
    and public.member_role_of(member_id) <> 'President'
  );

drop policy if exists "heads remove from their committee" on public.committee_memberships;
create policy "heads remove from their committee" on public.committee_memberships
  for delete to authenticated
  using (not is_head and public.is_committee_head(committee_id));

-- 015's roster policy edited organization_members.committee_id, which is derived now.
drop policy if exists "heads manage their roster" on public.organization_members;
drop function if exists public.head_committee_of(uuid);

-- Announcements: a 'committees' announcement reaches everyone in ANY target committee,
-- and a head may target any committee they lead.
drop policy if exists "announcements readable by audience" on public.announcements;
create policy "announcements readable by audience" on public.announcements
  for select to authenticated
  using (
    public.is_app_admin()
    or created_by = auth.uid()
    or (scope <> 'app' and public.is_org_leadership(organization_id))
    or (
      not is_draft and (
        scope = 'app'
        or (scope = 'org' and public.is_org_member(organization_id))
        or (scope = 'committees' and exists (
              select 1
              from public.announcement_committees ac
              join public.committee_memberships cm on cm.committee_id = ac.committee_id
              where ac.announcement_id = announcements.id and cm.user_id = auth.uid()))
      )
    )
  );

drop policy if exists "announcement committees added by owners" on public.announcement_committees;
create policy "announcement committees added by owners" on public.announcement_committees
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.announcements a
      join public.committees c on c.organization_id = a.organization_id
      where a.id = announcement_committees.announcement_id
        and c.id = announcement_committees.committee_id
        and a.scope = 'committees'
        and (a.created_by = auth.uid() or public.is_org_leadership(a.organization_id))
        and (public.is_org_leadership(a.organization_id) or public.is_committee_head(c.id))
    )
  );

-- Roster for the organization pages, now with every committee a person is in.
drop function if exists public.get_org_members(uuid);
create function public.get_org_members(p_org uuid)
returns table (
  id uuid, user_id uuid, role text, committee_id uuid,
  committee_ids uuid[], head_of uuid[],
  full_name text, username text, email text, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, m.role, m.committee_id,
         coalesce((select array_agg(cm.committee_id order by cm.created_at)
                   from public.committee_memberships cm where cm.member_id = m.id), '{}'::uuid[]),
         coalesce((select array_agg(cm.committee_id order by cm.created_at)
                   from public.committee_memberships cm where cm.member_id = m.id and cm.is_head), '{}'::uuid[]),
         p.full_name, p.username,
         case when public.is_org_manager(p_org) then u.email::text end,
         m.created_at
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.organization_id = p_org
    and (public.is_org_member(p_org) or public.is_app_admin())
  order by (m.role = 'President') desc, p.full_name nulls last;
$$;
grant execute on function public.get_org_members(uuid) to authenticated;

-- ============================ PART 2: task scope ============================
--
-- tasks.organization_id: null = a personal task, only its owner sees it (as before).
-- Set = a task for that organization: every member can see it, and it can be edited
-- by whoever created it and by the organization's managers (President, Adviser, Admin).
-- If the organization is deleted its tasks turn back into personal ones.

alter table public.tasks
  add column if not exists organization_id uuid references public.organizations(id) on delete set null;
create index if not exists tasks_organization_idx on public.tasks (organization_id) where organization_id is not null;

drop policy if exists "Users can manage their own tasks" on public.tasks;
drop policy if exists "Users manage their own tasks" on public.tasks;
create policy "Users manage their own tasks" on public.tasks
  for all to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (organization_id is null or public.is_org_member(organization_id) or public.is_app_admin())
  );

drop policy if exists "Org members read org tasks" on public.tasks;
create policy "Org members read org tasks" on public.tasks
  for select to authenticated
  using (organization_id is not null and (public.is_org_member(organization_id) or public.is_app_admin()));

drop policy if exists "Managers edit org tasks" on public.tasks;
create policy "Managers edit org tasks" on public.tasks
  for update to authenticated
  using (organization_id is not null and public.is_org_manager(organization_id))
  with check (organization_id is not null and public.is_org_manager(organization_id));

drop policy if exists "Managers delete org tasks" on public.tasks;
create policy "Managers delete org tasks" on public.tasks
  for delete to authenticated
  using (organization_id is not null and public.is_org_manager(organization_id));

-- Whoever edits a task, it stays its creator's task.
create or replace function public.tasks_lock_owner()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    new.user_id := old.user_id;
  end if;
  return new;
end $$;

drop trigger if exists tasks_lock_owner_trg on public.tasks;
create trigger tasks_lock_owner_trg before update on public.tasks
  for each row execute function public.tasks_lock_owner();
