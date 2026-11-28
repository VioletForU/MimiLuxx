-- Organization hub: customizable profile, quick links, deadlines, committee
-- descriptions, shareable invite links, and role-based access for the people who
-- run an organization. Run AFTER 008, 010, 011 and 014. Safe to re-run.
--
-- Who can do what inside ONE organization (the database enforces all of this;
-- the screens only hide buttons):
--
--   President, Adviser (Coordinator), app Admin   "managers"
--       edit the profile, links and deadlines; create / edit / delete committees;
--       assign Committee Heads; invite, promote, demote and remove members.
--       Nobody below Admin can hand out or change the President role.
--   Committee Head
--       edits their OWN committee's name and description and moves plain Members
--       in and out of it. Cannot change anyone's role.
--   Vice President, Secretary, Member
--       read everything in the organization.
--   Deleting an organization stays an app-Admin-only action (admin panel).

-- --------------------------------------------------------------- helpers --

-- President or Adviser of p_org, or an app Admin.
create or replace function public.is_org_manager(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_app_admin()
      or exists (select 1 from public.organization_members
                 where organization_id = p_org and user_id = auth.uid()
                   and role in ('President','Adviser'));
$$;

-- The committee the signed-in person heads in p_org (null if none).
create or replace function public.head_committee_of(p_org uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select committee_id from public.organization_members
  where organization_id = p_org and user_id = auth.uid()
    and role = 'Committee Head' and committee_id is not null
  limit 1;
$$;

-- Does the signed-in person head this committee?
create or replace function public.is_committee_head(p_committee uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_committee is not null
     and exists (select 1 from public.organization_members
                 where user_id = auth.uid() and role = 'Committee Head'
                   and committee_id = p_committee);
$$;

grant execute on function public.is_org_manager(uuid) to authenticated;
grant execute on function public.head_committee_of(uuid) to authenticated;
grant execute on function public.is_committee_head(uuid) to authenticated;

-- --------------------------------------------------------------- columns --

alter table public.organizations
  add column if not exists description  text,
  add column if not exists banner_url   text,
  add column if not exists logo_url     text,
  add column if not exists accent_color text;

alter table public.organizations drop constraint if exists organizations_accent_color_check;
alter table public.organizations add constraint organizations_accent_color_check
  check (accent_color is null or accent_color ~ '^#[0-9a-fA-F]{6}$');

alter table public.organizations drop constraint if exists organizations_description_check;
alter table public.organizations add constraint organizations_description_check
  check (description is null or char_length(description) <= 600);

alter table public.committees add column if not exists description text;

alter table public.committees drop constraint if exists committees_description_check;
alter table public.committees add constraint committees_description_check
  check (description is null or char_length(description) <= 280);

-- ---------------------------------------------------------------- guards --
-- Row-level security can't say "you may edit this column but not that one",
-- so small triggers pin the columns nobody should change from the app.
-- (auth.uid() is null for the service key and the SQL editor, which skip them.)

create or replace function public.organizations_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_app_admin() then
    new.slug := old.slug;                 -- links and bookmarks depend on it
    new.created_by := old.created_by;
  end if;
  return new;
end $$;

drop trigger if exists organizations_guard_trg on public.organizations;
create trigger organizations_guard_trg before update on public.organizations
  for each row execute function public.organizations_guard();

create or replace function public.committees_lock_org()
returns trigger language plpgsql as $$
begin
  if new.organization_id <> old.organization_id then
    raise exception 'A committee cannot move to another organization.';
  end if;
  return new;
end $$;

drop trigger if exists committees_lock_org_trg on public.committees;
create trigger committees_lock_org_trg before update on public.committees
  for each row execute function public.committees_lock_org();

create or replace function public.members_lock_identity()
returns trigger language plpgsql as $$
begin
  if new.organization_id <> old.organization_id or new.user_id <> old.user_id then
    raise exception 'A membership cannot be moved to another organization or person.';
  end if;
  return new;
end $$;

drop trigger if exists members_lock_identity_trg on public.organization_members;
create trigger members_lock_identity_trg before update on public.organization_members
  for each row execute function public.members_lock_identity();

-- --------------------------------------------- organizations: edit profile --

drop policy if exists "managers edit organization profile" on public.organizations;
create policy "managers edit organization profile" on public.organizations
  for update to authenticated
  using (public.is_org_manager(id))
  with check (public.is_org_manager(id));

-- ----------------------------------------- members: managers, not just the
-- president. The President row stays protected: only an Admin can touch it.

drop policy if exists "president adds members"  on public.organization_members;
drop policy if exists "president edits members" on public.organization_members;
drop policy if exists "president removes members" on public.organization_members;
drop policy if exists "managers add members"    on public.organization_members;
drop policy if exists "managers edit members"   on public.organization_members;
drop policy if exists "managers remove members" on public.organization_members;
drop policy if exists "heads manage their roster" on public.organization_members;

create policy "managers add members" on public.organization_members
  for insert to authenticated
  with check (public.is_org_manager(organization_id) and role <> 'President');

create policy "managers edit members" on public.organization_members
  for update to authenticated
  using (public.is_org_manager(organization_id) and role <> 'President')
  with check (public.is_org_manager(organization_id) and role <> 'President');

create policy "managers remove members" on public.organization_members
  for delete to authenticated
  using (public.is_org_manager(organization_id) and role <> 'President');

-- A Committee Head may only move plain Members between "no committee" and their
-- own committee. They can't change roles, and can't take someone out of another
-- committee.
create policy "heads manage their roster" on public.organization_members
  for update to authenticated
  using (
    role = 'Member'
    and public.head_committee_of(organization_id) is not null
    and (committee_id is null or committee_id = public.head_committee_of(organization_id))
  )
  with check (
    role = 'Member'
    and (committee_id is null or committee_id = public.head_committee_of(organization_id))
  );

-- ------------------------------------------------------------ committees --

drop policy if exists "president adds committees"   on public.committees;
drop policy if exists "president removes committees" on public.committees;
drop policy if exists "managers add committees"     on public.committees;
drop policy if exists "managers remove committees"  on public.committees;
drop policy if exists "managers and heads edit committees" on public.committees;

create policy "managers add committees" on public.committees
  for insert to authenticated
  with check (public.is_org_manager(organization_id));

create policy "managers remove committees" on public.committees
  for delete to authenticated
  using (public.is_org_manager(organization_id));

create policy "managers and heads edit committees" on public.committees
  for update to authenticated
  using (public.is_org_manager(organization_id) or public.is_committee_head(id))
  with check (public.is_org_manager(organization_id) or public.is_committee_head(id));

-- --------------------------------------------------------- email invites --

drop policy if exists "president manages invites" on public.organization_invites;
drop policy if exists "managers manage invites"   on public.organization_invites;
create policy "managers manage invites" on public.organization_invites
  for all to authenticated
  using (public.is_org_manager(organization_id))
  with check (public.is_org_manager(organization_id));

-- Same roster as before; emails are now visible to every manager.
create or replace function public.get_org_members(p_org uuid)
returns table (
  id uuid, user_id uuid, role text, committee_id uuid,
  full_name text, username text, email text, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, m.role, m.committee_id,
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

-- ------------------------------------------------------------ invite links --
-- A link anyone can open while signed in to join with a fixed role. It can
-- expire, be capped at N uses, and be revoked. Links can't grant Adviser or
-- President: those go through a named email invite or an Admin.

create table if not exists public.organization_invite_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  token           text not null unique
                  default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  role            text not null default 'Member'
                  check (role in ('Vice President','Secretary','Committee Head','Member')),
  committee_id    uuid references public.committees(id) on delete cascade,
  max_uses        integer check (max_uses is null or max_uses > 0),
  uses            integer not null default 0,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '7 days',
  revoked_at      timestamptz,
  check (role <> 'Committee Head' or committee_id is not null)
);
create index if not exists organization_invite_links_org_idx
  on public.organization_invite_links (organization_id, created_at desc);

alter table public.organization_invite_links enable row level security;

drop policy if exists "managers manage invite links" on public.organization_invite_links;
create policy "managers manage invite links" on public.organization_invite_links
  for all to authenticated
  using (public.is_org_manager(organization_id))
  with check (
    public.is_org_manager(organization_id)
    and (committee_id is null or exists (
      select 1 from public.committees c
      where c.id = committee_id and c.organization_id = organization_invite_links.organization_id))
  );

-- What a link is for, shown on the join page before the person accepts.
create or replace function public.peek_invite_link(p_token text)
returns table (
  org_name text, org_slug text, role text, committee_name text,
  valid boolean, already_member boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  return query
  select o.name, o.slug, l.role, c.name,
         (l.revoked_at is null and l.expires_at > now()
          and (l.max_uses is null or l.uses < l.max_uses)),
         exists (select 1 from public.organization_members m
                 where m.organization_id = l.organization_id and m.user_id = auth.uid())
  from public.organization_invite_links l
  join public.organizations o on o.id = l.organization_id
  left join public.committees c on c.id = l.committee_id
  where l.token = p_token;
end $$;
grant execute on function public.peek_invite_link(text) to authenticated;

-- Joins the signed-in person through a link and returns the organization's slug.
create or replace function public.redeem_invite_link(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare
  l public.organization_invite_links%rowtype;
  v_slug text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to join this organization.';
  end if;

  -- Lock the row so two people can't both take the last use.
  select * into l from public.organization_invite_links where token = p_token for update;
  if not found or l.revoked_at is not null or l.expires_at <= now()
     or (l.max_uses is not null and l.uses >= l.max_uses) then
    raise exception 'This invite link has expired or is no longer valid.';
  end if;

  select slug into v_slug from public.organizations where id = l.organization_id;

  if exists (select 1 from public.organization_members
             where organization_id = l.organization_id and user_id = auth.uid()) then
    return v_slug;                       -- already in: nothing to do, nothing used up
  end if;

  insert into public.organization_members (organization_id, user_id, role, committee_id)
  values (l.organization_id, auth.uid(), l.role, l.committee_id);

  update public.organization_invite_links set uses = uses + 1 where id = l.id;
  return v_slug;
end $$;
grant execute on function public.redeem_invite_link(text) to authenticated;

-- --------------------------------------------------- pinned info widgets --

create table if not exists public.organization_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  label           text not null check (char_length(label) between 1 and 60),
  url             text not null check (url ~* '^https?://' and char_length(url) <= 2000),
  position        integer not null default 0,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists organization_links_org_idx
  on public.organization_links (organization_id, position, created_at);

create table if not exists public.organization_deadlines (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title           text not null check (char_length(title) between 1 and 120),
  due_date        date not null,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists organization_deadlines_org_idx
  on public.organization_deadlines (organization_id, due_date);

alter table public.organization_links enable row level security;
alter table public.organization_deadlines enable row level security;

drop policy if exists "links readable by members" on public.organization_links;
create policy "links readable by members" on public.organization_links
  for select to authenticated
  using (public.is_org_member(organization_id) or public.is_app_admin());

drop policy if exists "managers write links" on public.organization_links;
create policy "managers write links" on public.organization_links
  for all to authenticated
  using (public.is_org_manager(organization_id))
  with check (public.is_org_manager(organization_id));

drop policy if exists "deadlines readable by members" on public.organization_deadlines;
create policy "deadlines readable by members" on public.organization_deadlines
  for select to authenticated
  using (public.is_org_member(organization_id) or public.is_app_admin());

drop policy if exists "managers write deadlines" on public.organization_deadlines;
create policy "managers write deadlines" on public.organization_deadlines
  for all to authenticated
  using (public.is_org_manager(organization_id))
  with check (public.is_org_manager(organization_id));

-- ----------------------------------------------------- logo / banner files --
-- PUBLIC bucket (logos and banners aren't secret, and a plain <img> can show
-- them). Only managers can write, and only inside their own organization's
-- folder:  <organization id>/<file>.  No SVG: it can carry scripts.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-assets', 'org-assets', true, 5242880,
        array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "org assets insert" on storage.objects;
drop policy if exists "org assets update" on storage.objects;
drop policy if exists "org assets delete" on storage.objects;

create policy "org assets insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'org-assets'
    and public.is_org_manager(public.uuid_or_null((storage.foldername(name))[1])));

create policy "org assets update" on storage.objects for update to authenticated
  using (bucket_id = 'org-assets'
    and public.is_org_manager(public.uuid_or_null((storage.foldername(name))[1])));

create policy "org assets delete" on storage.objects for delete to authenticated
  using (bucket_id = 'org-assets'
    and public.is_org_manager(public.uuid_or_null((storage.foldername(name))[1])));
