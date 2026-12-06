-- Onboarding flag. Run anytime. Safe to re-run.
--
-- profiles.onboarded_at is null for someone who has not finished onboarding.
-- Everyone who already has an account is marked as onboarded ONCE, when the
-- column is first added, so only accounts created from now on see onboarding.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'onboarded_at'
  ) then
    alter table public.profiles add column onboarded_at timestamptz;
    update public.profiles set onboarded_at = now();
  end if;
end $$;
