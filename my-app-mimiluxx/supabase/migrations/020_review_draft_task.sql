begin;

create or replace function public.review_task_draft(p_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  update public.task_drafts
     set status = p_status
   where id = p_id
     and submitted_by = auth.uid()
     and status = 'pending review';

  if not found then
    raise exception 'Draft not found or already reviewed' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.review_task_draft(uuid, text) from public, anon;
grant execute on function public.review_task_draft(uuid, text) to authenticated;

commit;
