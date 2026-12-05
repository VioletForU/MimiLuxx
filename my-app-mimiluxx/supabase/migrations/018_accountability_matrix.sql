-- Accountability matrix: per-committee task counts for one organization.
-- Run AFTER 010 (is_org_leadership) and 017 (committee_memberships, tasks.organization_id).
-- Safe to re-run.
--
-- Only counts tasks that belong to this organization (tasks.organization_id = p_org),
-- so members' personal tasks and tasks from other organizations are never exposed.
-- The function is security definer, so it enforces access itself: leadership sees every
-- committee, a committee head sees only the committees they lead.

create or replace function public.get_accountability_matrix(p_org uuid)
returns table (
  committee_id   uuid,
  committee_name text,
  member_count   bigint,
  total_tasks    bigint,
  todo           bigint,
  in_progress    bigint,
  done           bigint,
  overdue        bigint,
  last_activity  timestamptz
)
language sql stable security definer set search_path = public as $$
  select
    c.id,
    c.name,
    count(distinct cm.user_id),
    count(t.id),
    count(t.id) filter (where t.status = 'todo'),
    count(t.id) filter (where t.status = 'in_progress'),
    count(t.id) filter (where t.status = 'done'),
    count(t.id) filter (where t.status <> 'done' and t.due_date < current_date),
    max(t.updated_at)
  from public.committees c
  left join public.committee_memberships cm
         on cm.committee_id = c.id
  left join public.tasks t
         on t.user_id = cm.user_id
        and t.organization_id = p_org
  where c.organization_id = p_org
    and (
      public.is_org_leadership(p_org)
      or public.is_committee_head(c.id)
    )
  group by c.id, c.name
  order by c.name;
$$;

revoke all on function public.get_accountability_matrix(uuid) from public, anon;
grant execute on function public.get_accountability_matrix(uuid) to authenticated;
