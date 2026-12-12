-- Sign-up email domains + a lock on profiles.role. Run AFTER 021. Safe to re-run.
--
-- 1) Institutional email only. List your school's domains in allowed_email_domains.
--    While the list is EMPTY, any address is accepted (so this can't lock you out by
--    accident). Subdomains count: 'school.edu.ph' also allows 'cs.school.edu.ph'.
--      insert into public.allowed_email_domains (domain) values ('school.edu.ph');
--
-- 2) Nobody can change their own profiles.role from the browser any more. Only the admin
--    panel (which uses the service-role key) or an app Admin can. This matters because
--    is_app_admin() reads profiles.role: before this, a member could make themselves Admin.

begin;

create table if not exists public.allowed_email_domains (
  domain     text primary key check (domain = lower(domain) and domain !~ '[@\s]'),
  created_at timestamptz not null default now()
);
alter table public.allowed_email_domains enable row level security;
drop policy if exists "domains readable" on public.allowed_email_domains;
create policy "domains readable" on public.allowed_email_domains for select using (true);
drop policy if exists "domains managed by admins" on public.allowed_email_domains;
create policy "domains managed by admins" on public.allowed_email_domains
  for all to authenticated using (public.is_app_admin()) with check (public.is_app_admin());

-- Used by the sign-up form for a friendly message, and by the trigger below.
create or replace function public.email_domain_allowed(p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.allowed_email_domains)
      or exists (
           select 1 from public.allowed_email_domains d
            where lower(split_part(p_email, '@', 2)) = d.domain
               or lower(split_part(p_email, '@', 2)) like '%.' || d.domain);
$$;
grant execute on function public.email_domain_allowed(text) to anon, authenticated;

-- The real check: Supabase cannot create the account if the domain isn't allowed.
create or replace function public.enforce_signup_domain()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is not null and not public.email_domain_allowed(new.email) then
    raise exception 'Use your institutional email address to sign up.' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists enforce_signup_domain on auth.users;
create trigger enforce_signup_domain
  before insert on auth.users
  for each row execute function public.enforce_signup_domain();

-- Role lock.
create or replace function public.profiles_lock_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null           -- service role / SQL editor: allowed
     and not public.is_app_admin() then
    raise exception 'Only an Admin can change roles.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_lock_role on public.profiles;
create trigger profiles_lock_role
  before update on public.profiles
  for each row execute function public.profiles_lock_role();

commit;
