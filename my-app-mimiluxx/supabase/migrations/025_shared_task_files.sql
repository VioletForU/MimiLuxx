-- Files attached to a task are visible to everyone who can see the task. Run AFTER 006 and 017. Safe to re-run.
--
-- Before this, a file could only be opened by the person who uploaded it, so every other member
-- of the organization had to upload it again. Now:
--   * an organization task's files can be listed and opened by every member of that organization
--     (and an app Admin), the same people who can see the task itself;
--   * a personal task's files stay private to its owner;
--   * adding and deleting files is still limited to the person who uploaded them.

drop policy if exists "attachments select own" on public.task_attachments;
drop policy if exists "attachments select visible" on public.task_attachments;
create policy "attachments select visible" on public.task_attachments
  for select to authenticated
  using (
    user_id = auth.uid()
    -- tasks has its own row-level security, so this finds the task only if you may see it
    or exists (select 1 from public.tasks t where t.id = task_id)
  );

-- Storage: allow opening a file when its attachment row is visible to you.
drop policy if exists "task files read" on storage.objects;
create policy "task files read" on storage.objects for select to authenticated
  using (
    bucket_id = 'task-files'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.task_attachments a where a.path = name)
    )
  );
