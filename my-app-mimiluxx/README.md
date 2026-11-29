This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Email notifications

Emails go out through `lib/email.ts` (SMTP). Everything lives in `lib/notify/` (`core.ts` shared rules, `templates.ts` layout, `events.ts` one function per email). Run `supabase/migrations/019_email_triggers.sql` and then `020_reject_revisions_announce_all.sql` first.

| Env var | Purpose |
| --- | --- |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Mail server. Missing any of these switches email off; in-app features keep working. |
| `NEXT_PUBLIC_SITE_URL` | Base address for the links in emails (e.g. `https://mimiluxx.vercel.app`). |
| `CRON_SECRET` | Required for the daily job (`vercel.json` -> `/api/cron/task-deadlines`): task due-soon/overdue reminders and scheduled announcements. Vercel sends it automatically. |
| `SUPABASE_SERVICE_ROLE_KEY` | Already required; the senders use it to read recipients' addresses. |

Rules every email follows: sent only after the change is saved; failures are logged (`[email] ...` in Vercel Logs) and never fail the request; the person who did the action is not emailed; the recipient's switch under Settings > Notifications is respected; a database flag is claimed before sending so nothing is sent twice.
