-- Show members' profile pictures (profiles.avatar_url, uploaded in Settings) on the organization
-- pages, folder cards and task assignees. Run AFTER 017. Safe to re-run.
--
-- Same roster function as before with one more column at the end. The pictures themselves are in the
-- public "avatars" bucket (002_profile_settings.sql), so only the link is handed out here, and only to
-- people inside the organization (or an Admin), exactly like the rest of the roster.

drop function if exists public.get_org_members(uuid);
create function public.get_org_members(p_org uuid)
returns table (
  id uuid, user_id uuid, role text, committee_id uuid,
  committee_ids uuid[], head_of uuid[],
  full_name text, username text, email text, created_at timestamptz,
  avatar_url text
)
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, m.role, m.committee_id,
         coalesce((select array_agg(cm.committee_id order by cm.created_at)
                   from public.committee_memberships cm where cm.member_id = m.id), '{}'::uuid[]),
         coalesce((select array_agg(cm.committee_id order by cm.created_at)
                   from public.committee_memberships cm where cm.member_id = m.id and cm.is_head), '{}'::uuid[]),
         p.full_name, p.username,
         case when public.is_org_manager(p_org) then u.email::text end,
         m.created_at,
         p.avatar_url
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.organization_id = p_org
    and (public.is_org_member(p_org) or public.is_app_admin())
  order by (m.role = 'President') desc, p.full_name nulls last;
$$;
grant execute on function public.get_org_members(uuid) to authenticated;
