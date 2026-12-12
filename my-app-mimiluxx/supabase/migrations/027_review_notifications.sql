-- Tell a member when their file is approved or sent back for revision. Run AFTER 012 and 016. Safe to re-run.
--
-- A reviewer's decision on several files at once (the review board saves one row per file) becomes ONE
-- notification. The member sees it in their notifications and it opens their folder, where each file
-- now shows its status and the reviewer's feedback.

create or replace function public.notify_file_reviewed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_slug text;
  v_committee uuid;
  v_name text;
  v_link text;
  v_key text;
  v_title text;
  v_body text;
begin
  if new.status = 'pending' or new.owner_id = new.reviewed_by then
    return new;
  end if;
  -- Only when the decision is new or changed (saving the same decision again stays quiet).
  if tg_op = 'UPDATE' and old.status = new.status and old.feedback is not distinct from new.feedback then
    return new;
  end if;

  select slug into v_slug from public.organizations where id = new.organization_id;
  select committee_id into v_committee from public.organization_members
   where organization_id = new.organization_id and user_id = new.owner_id;
  select coalesce(nullif(btrim(full_name), ''), nullif(btrim(username), ''), 'A reviewer')
    into v_name from public.profiles where id = new.reviewed_by;
  v_name := coalesce(v_name, 'A reviewer');

  if v_slug is not null and v_committee is not null then
    v_link := '/orgs/' || v_slug || '/folders/' || v_committee || '/' || new.owner_id;
  end if;

  if new.status = 'revision_requested' then
    v_title := 'Revision requested';
    v_body := v_name || ' asked you to revise a file.' || case when new.feedback is not null then ' "' || left(new.feedback, 140) || '"' else '' end;
  else
    v_title := 'File approved';
    v_body := v_name || ' approved your file.';
  end if;

  v_key := 'review:' || new.owner_id || ':' || coalesce(new.reviewed_by::text, 'x') || ':' || new.status;

  update public.notifications
     set created_at = now(), body = v_body, title = v_title, item_count = item_count + 1
   where user_id = new.owner_id and dedupe_key = v_key and read_at is null
     and created_at > now() - interval '2 minutes';

  if not found then
    insert into public.notifications (user_id, type, title, body, link, dedupe_key)
    values (new.owner_id, 'file_reviewed', v_title, v_body, v_link, v_key);
  end if;
  return new;
end $$;

drop trigger if exists member_file_review_notify on public.member_file_reviews;
create trigger member_file_review_notify after insert or update on public.member_file_reviews
  for each row execute function public.notify_file_reviewed();
