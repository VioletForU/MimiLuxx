import { escapeHtml } from "@/lib/email";

/**
 * One layout for every notification email, in the same look as folderFilesEmail()
 * (lib/email.ts). Everything a person can type is escaped. Pure functions: no I/O.
 */

export type EmailDetail = { label: string; value: string };

export type EmailSpec = {
  subject: string;
  /** Big line at the top, e.g. "Your submission was approved". */
  heading: string;
  /** Organization (and optionally committee) the email is about: gives it context. */
  orgName: string;
  /** One or two sentences under the heading. */
  intro?: string;
  /** Small label/value rows: item title, decision, due date, who did it. */
  details?: EmailDetail[];
  /** A quoted block for free text someone wrote (reviewer notes, an announcement body). */
  quote?: { label: string; text: string };
  cta: { label: string; url: string };
  /** Which Settings > Notifications switch controls this email. Omit for invitations. */
  settingsHint?: string;
};

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export function renderEmail(spec: EmailSpec) {
  const quote = spec.quote ? { label: spec.quote.label, text: clip(spec.quote.text.trim(), 1200) } : null;
  const footer = spec.settingsHint
    ? `You can turn these emails off in Settings > Notifications (${spec.settingsHint}).`
    : "You received this because someone invited you to MimiLuxx.";

  const text = [
    `${spec.heading}.`,
    spec.orgName,
    ...(spec.intro ? ["", spec.intro] : []),
    ...(spec.details?.length ? ["", ...spec.details.map((d) => `${d.label}: ${d.value}`)] : []),
    ...(quote ? ["", `${quote.label}:`, quote.text] : []),
    "",
    `${spec.cta.label}: ${spec.cta.url}`,
    "",
    footer,
  ].join("\n");

  const detailRows = (spec.details ?? [])
    .map(
      (d) =>
        `<tr><td style="padding:3px 12px 3px 0;font-size:13px;color:#6b6b6b;white-space:nowrap;vertical-align:top">${escapeHtml(d.label)}</td>` +
        `<td style="padding:3px 0;font-size:14px;color:#111">${escapeHtml(d.value)}</td></tr>`
    )
    .join("");

  const html = `<!doctype html><html><body style="margin:0;background:#E8EAEF;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#111">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:16px;padding:28px">
      <tr><td style="font-size:26px;font-weight:900;letter-spacing:-0.5px">Mimi<span style="color:#E5252A">Luxx</span></td></tr>
      <tr><td style="padding-top:20px;font-size:18px;font-weight:700">${escapeHtml(spec.heading)}</td></tr>
      <tr><td style="padding-top:4px;font-size:13px;color:#6b6b6b">${escapeHtml(spec.orgName)}</td></tr>
      ${spec.intro ? `<tr><td style="padding-top:14px;font-size:14px;line-height:1.5">${escapeHtml(spec.intro)}</td></tr>` : ""}
      ${detailRows ? `<tr><td style="padding-top:14px"><table role="presentation" cellpadding="0" cellspacing="0">${detailRows}</table></td></tr>` : ""}
      ${
        quote
          ? `<tr><td style="padding-top:16px"><div style="font-size:12px;font-weight:700;color:#6b6b6b;padding-bottom:4px">${escapeHtml(quote.label)}</div><div style="border-left:3px solid #E5252A;background:#F6F6F6;padding:10px 14px;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(quote.text)}</div></td></tr>`
          : ""
      }
      <tr><td style="padding-top:22px"><a href="${escapeHtml(spec.cta.url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 22px;border-radius:999px">${escapeHtml(spec.cta.label)}</a></td></tr>
      <tr><td style="padding-top:24px;font-size:12px;color:#8a8a8a">${escapeHtml(footer).replace("&gt;", "&rsaquo;")}</td></tr>
    </table>
  </td></tr></table></body></html>`;

  return { subject: spec.subject, text, html };
}
