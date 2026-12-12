# Workflow fixes: what changed and how to set it up

## Setup (do these in order)

1. **Run two migrations** in the Supabase SQL editor, in order:
   - `supabase/migrations/021_proposal_workflow.sql`
   - `supabase/migrations/022_signup_domain_and_role_lock.sql`

   Both are safe to re-run. Existing proposals are kept: a proposal gets its submitter's
   organization when the submitter belongs to exactly one. The rest can only be decided by an app Admin.
2. **List your school's email domain** (until you do, any email can still sign up):
   ```sql
   insert into public.allowed_email_domains (domain) values ('yourschool.edu.ph');
   ```
3. **In Vercel → Settings → Environment Variables**, add:
   - `CRON_SECRET`: any long random string (Vercel's daily cron uses it to call the reminder job)
   - `SUPABASE_SERVICE_ROLE_KEY`: you probably already have this for the admin panel
   - optional: `NEXT_PUBLIC_APP_TIME_ZONE` (defaults to `Asia/Manila`)
   - optional: the `SMTP_*` / `EMAIL_FROM` variables, if you want reminders by email as well as in the app
4. Redeploy. `vercel.json` schedules the reminder job once a day at 08:00 Manila time.
   Vercel's free (Hobby) plan only allows daily cron jobs. "Run check now" on the Approvals page runs it any time.

## 1. Task flow after creating a task

- **Create task** now saves, uploads any attachments, and returns you to the list you came from
  (My tasks, or the organization's Tasks tab). The new task is highlighted and a "Task created" message shows.
- **Create & add another** keeps you on the form for entering several tasks in a row.
- **Attachments** can be added on the create form, so you no longer need the edit screen for files.
  If a file fails, the task panel opens on My tasks so you can retry there.
- **Opening a task** from the dashboard or the org Tasks tab now opens the task panel
  (status, files, comments), not the edit form. Edit is still one click away inside the panel.
- Approving AI drafts refreshes the list in place instead of reloading the whole page.

## 2–3. Proposals belong to an organization, and approvals can't be bypassed

- Proposals now have an `organization_id` and `committee_id`. The form asks for both, and
  previews the route based on your role **in that organization**.
- Stage 1 can only be decided by the head of **that committee**. Other stages are checked
  against the organization's roles, not the global profile role.
- `proposals`, `approval_stages` and the new `proposal_events` table are created by a migration,
  with row-level security: you only see proposals you submitted, can act on, or lead.
- Nobody can write to these tables directly. Every change goes through a database function:
  `submit_proposal`, `decide_proposal_stage`, `resubmit_proposal`.

## 4. Rejected proposals can be resubmitted

The submitter sees a **Fix it and resubmit** form on a rejected proposal. It goes back to stage 1
as revision 2, 3, and so on, and the earlier decisions and reasons stay in a **History** list.

## 5. Overdue approvals actually do something

- Reminders go to the approver (in the app, plus email if SMTP is set up) once a stage passes its
  time limit, and again every "repeat hours".
- Time limits now exist for the **Adviser** too.
- **Run check now** really sends the reminders and tells you how many went out.
- People can turn the emails off under Settings → Notifications → Approval reminders.

## 6. Proposals can't get stuck

- **Half-created proposals:** submitting is one transaction, so you get the proposal and its stages, or nothing.
- **Ignored errors:** approving or rejecting updates the stage and the proposal together, in one transaction.
- **Double approvals:** the proposal row is locked while deciding, so a second click gets "already decided".
- **Backup approvers:**
  - At submission, a missing role is replaced: no committee head means that stage is skipped,
    and the President and Adviser stand in for each other. If nobody at all can approve, the
    form says so instead of creating a proposal that waits forever.
  - While a proposal waits, if the role holder leaves **or** the stage passes its time limit,
    the backup role can decide it (Committee Head → President, President → Adviser,
    Adviser → President). The decision is marked "(backup)".

## 7. Smaller fixes

- **Institutional email:** sign-up checks the domain list, and the database enforces it.
- **Adviser:** now has a job. They are the President's backup approver, and they review the President's own proposals.
  To make the Adviser the final stage for every proposal instead, edit `proposal_chain_for()`
  in 021 and `APPROVERS_BY_SUBMITTER` in `lib/types/roles.ts`.
- **Time zone:** "Due Today" and "Overdue" use Manila time on the server, so they switch at midnight, not 8 AM.
- **Role lock (bonus, 022):** members can no longer change their own `profiles.role`
  (before this, anyone could make themselves Admin from the browser console).

## Where to change the routing

`proposal_chain_for()` and `backup_role_for()` in `021_proposal_workflow.sql` decide the real routing.
`lib/types/roles.ts` only drives the preview on the form, so keep the two in sync.
