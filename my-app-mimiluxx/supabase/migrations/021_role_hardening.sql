-- Role hardening. Run AFTER 017. Safe to re-run.
--
-- 1) Nobody can change profiles.role from the app. Only the service key
--    (admin panel, SQL editor) can; auth.uid() is null for both.
-- 2) A Committee Head can only add plain Members / Committee Heads to their
--    committee, so they can't gain access to an officer's personal folder.
-- 3) claim_my_invites() only honours invites for a CONFIRMED email address.

-- 1 -------------------------------------------------------------------------
create or replace function public.profiles_lock_role()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    new.role := old.role;
  end if;
  return new;
end $$;

drop trigger if exists profiles_lock_role_trg on public.profiles;
create trigger profiles_lock_role_trg before update on public.profiles
  for each row execute function public.profiles_lock_role();

-- 2 -------------------------------------------------------------------------
drop policy if exists "heads add to their committee" on public.committee_memberships;
create policy "heads add to their committee" on public.committee_memberships
  for insert to authenticated
  with check (
    not is_head
    and public.is_committee_head(committee_id)
    and public.member_role_of(member_id) in ('Member', 'Committee Head')
  );

-- 3 -------------------------------------------------------------------------
create or replace function public.claim_my_invites()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_count integer := 0;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into v_email
  from auth.users
  where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;

  with open_invites as (
    select * from public.organization_invites
    where lower(email) = v_email and accepted_at is null and expires_at > now()
  ), added as (
    insert into public.organization_members (organization_id, user_id, role, committee_id)
    select organization_id, auth.uid(), role, committee_id from open_invites
    on conflict (organization_id, user_id) do nothing
    returning 1
  )
  select count(*) into v_count from added;

  update public.organization_invites set accepted_at = now()
  where lower(email) = v_email and accepted_at is null and expires_at > now();

  return v_count;
end $$;
grant execute on function public.claim_my_invites() to authenticated;
