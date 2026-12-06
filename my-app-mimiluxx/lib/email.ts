import nodemailer from "nodemailer";

/**
 * Sends mail from ONE dedicated address (for example notifications@yourdomain.com)
 * through any SMTP provider. Server-only: never import this from a "use client" file.
 *
 * Environment variables:
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS   your provider's SMTP login
 *   EMAIL_FROM        the dedicated sender, e.g.  MimiLuxx <notifications@yourdomain.com>
 *   EMAIL_REPLY_TO    optional, where replies go
 * If any of the required ones is missing, email is simply switched off (in-app
 * notifications keep working).
 */
export function isEmailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.EMAIL_FROM);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

let transport: nodemailer.Transporter | null = null;

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465, // 465 = TLS from the start; 587 upgrades with STARTTLS
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      // A stuck mail server must fail fast, not hold a request open until the platform kills it.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return transport;
}

export async function sendEmail({ to, subject, text, html }: { to: string; subject: string; text: string; html: string }) {
  await getTransport().sendMail({
    from: process.env.EMAIL_FROM,
    replyTo: process.env.EMAIL_REPLY_TO || undefined,
    to,
    subject,
    text,
    html,
  });
}

/** The "a lead added a file to your folder" email. Everything inserted is escaped. */
export function folderFilesEmail({
  leadName,
  orgName,
  committeeName,
  fileNames,
  url,
}: {
  leadName: string;
  orgName: string;
  committeeName: string | null;
  fileNames: string[];
  url: string | null;
}) {
  const shown = fileNames.slice(0, 5);
  const more = fileNames.length - shown.length;
  const where = committeeName ? `${committeeName}, ${orgName}` : orgName;
  const headline =
    fileNames.length === 1
      ? `${leadName} added a file to your folder`
      : `${leadName} added ${fileNames.length} files to your folder`;

  const subject = `${headline} · ${orgName}`;

  const text = [
    headline + ".",
    `Folder: ${where}`,
    "",
    ...shown.map((f) => `  - ${f}`),
    ...(more > 0 ? [`  - and ${more} more`] : []),
    "",
    url ? `Open your folder: ${url}` : "Open MimiLuxx to see it.",
    "",
    "You can turn these emails off in Settings > Notifications.",
  ].join("\n");

  const items =
    shown.map((f) => `<li style="margin:2px 0">${escapeHtml(f)}</li>`).join("") +
    (more > 0 ? `<li style="margin:2px 0;color:#6b6b6b">and ${more} more</li>` : "");

  const html = `<!doctype html><html><body style="margin:0;background:#E8EAEF;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#111">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:16px;padding:28px">
      <tr><td style="font-size:26px;font-weight:900;letter-spacing:-0.5px">Mimi<span style="color:#E5252A">Luxx</span></td></tr>
      <tr><td style="padding-top:20px;font-size:18px;font-weight:700">${escapeHtml(headline)}</td></tr>
      <tr><td style="padding-top:4px;font-size:13px;color:#6b6b6b">${escapeHtml(where)}</td></tr>
      <tr><td style="padding-top:14px;font-size:14px"><ul style="margin:0;padding-left:18px">${items}</ul></td></tr>
      ${
        url
          ? `<tr><td style="padding-top:22px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 22px;border-radius:999px">Open your folder</a></td></tr>`
          : ""
      }
      <tr><td style="padding-top:24px;font-size:12px;color:#8a8a8a">You can turn these emails off in Settings &rsaquo; Notifications.</td></tr>
    </table>
  </td></tr></table></body></html>`;

  return { subject, text, html };
}


/* ------------------------------------------------------------------ tasks -- */

/** "Mar 5, 2026" from a YYYY-MM-DD date (no time zone involved: it is a calendar date). */
function formatDueDate(value: string): string {
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Subjects and names go into mail headers: never let a line break through. */
function oneLine(s: string): string {
  return s.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
}

function taskMailHtml({
  headline,
  where,
  rows,
  url,
  buttonLabel,
}: {
  headline: string;
  where: string | null;
  rows: { title: string; due: string | null }[];
  url: string | null;
  buttonLabel: string;
}) {
  const items = rows
    .map(
      (r) =>
        `<li style="margin:4px 0"><strong>${escapeHtml(r.title)}</strong>${
          r.due ? ` <span style="color:#6b6b6b">&middot; due ${escapeHtml(r.due)}</span>` : ""
        }</li>`
    )
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#E8EAEF;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#111">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:16px;padding:28px">
      <tr><td style="font-size:26px;font-weight:900;letter-spacing:-0.5px">Mimi<span style="color:#E5252A">Luxx</span></td></tr>
      <tr><td style="padding-top:20px;font-size:18px;font-weight:700">${escapeHtml(headline)}</td></tr>
      ${where ? `<tr><td style="padding-top:4px;font-size:13px;color:#6b6b6b">${escapeHtml(where)}</td></tr>` : ""}
      <tr><td style="padding-top:14px;font-size:14px"><ul style="margin:0;padding-left:18px">${items}</ul></td></tr>
      ${
        url
          ? `<tr><td style="padding-top:22px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 22px;border-radius:999px">${escapeHtml(buttonLabel)}</a></td></tr>`
          : ""
      }
      <tr><td style="padding-top:24px;font-size:12px;color:#8a8a8a">You can turn these emails off in Settings &rsaquo; Notifications &rsaquo; Task updates.</td></tr>
    </table>
  </td></tr></table></body></html>`;
}

/** "Someone assigned you one or more tasks". Everything inserted is escaped. */
export function taskAssignedEmail({
  assignerName,
  orgName,
  tasks,
  url,
}: {
  assignerName: string;
  orgName: string | null;
  tasks: { title: string; dueDate: string | null }[];
  url: string | null;
}) {
  const who = oneLine(assignerName) || "A committee lead";
  const headline =
    tasks.length === 1 ? `${who} assigned you a task` : `${who} assigned you ${tasks.length} tasks`;
  const subject = oneLine(`${headline}${orgName ? ` · ${orgName}` : ""}`);
  const rows = tasks.map((t) => ({ title: oneLine(t.title), due: t.dueDate ? formatDueDate(t.dueDate) : null }));

  const text = [
    headline + ".",
    ...(orgName ? [`Organization: ${oneLine(orgName)}`] : []),
    "",
    ...rows.map((r) => `  - ${r.title}${r.due ? ` (due ${r.due})` : ""}`),
    "",
    url ? `Open your tasks: ${url}` : "Open MimiLuxx to see it.",
    "",
    "You can turn these emails off in Settings > Notifications > Task updates.",
  ].join("\n");

  const html = taskMailHtml({ headline, where: orgName ? oneLine(orgName) : null, rows, url, buttonLabel: "Open your tasks" });
  return { subject, text, html };
}

/** "This task is due within 24 hours". Everything inserted is escaped. */
export function taskReminderEmail({
  title,
  dueDate,
  orgName,
  url,
}: {
  title: string;
  dueDate: string;
  orgName: string | null;
  url: string | null;
}) {
  const t = oneLine(title);
  const due = formatDueDate(dueDate);
  const headline = "A task is due within 24 hours";
  const subject = oneLine(`Reminder: "${t}" is due ${due}`);

  const text = [
    headline + ".",
    ...(orgName ? [`Organization: ${oneLine(orgName)}`] : []),
    "",
    `  - ${t} (due ${due})`,
    "",
    url ? `Open your tasks: ${url}` : "Open MimiLuxx to see it.",
    "",
    "You can turn these emails off in Settings > Notifications > Task updates.",
  ].join("\n");

  const html = taskMailHtml({
    headline,
    where: orgName ? oneLine(orgName) : null,
    rows: [{ title: t, due }],
    url,
    buttonLabel: "Open your tasks",
  });
  return { subject, text, html };
}
