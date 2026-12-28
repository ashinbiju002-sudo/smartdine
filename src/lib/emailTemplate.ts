import { escapeHtml, LOGO_CID } from "./email";

/**
 * SmartDine's email layout, as text and HTML. Mail apps ignore stylesheets and SVG, so it uses tables,
 * inline styles and a PNG logo that travels with the message (see sendEmail). Values are escaped.
 */
export type EmailContent = {
  to: string;
  subject: string;
  /** Large heading; the greeting takes its place when there is none. */
  title?: string;
  /** Short state above the heading, such as "Booking confirmed". */
  status?: string;
  greeting: string;
  intro: string;
  /** The booking's date, time, party and table, drawn as a calendar leaf. */
  booking?: { startAt: Date; party: string; table: string; reference: string };
  rows: [string, string][];
  note?: string;
  cta: { label: string; href: string };
  /** Why the reader gets this email. */
  reason?: string;
};

const FONT = "'DM Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = "#302520";
const MUTED = "#6f5d52";
const LINE = "#eadfd4";
const EMBER = "#b4502b";

export function renderEmail(c: EmailContent) {
  const e = escapeHtml;
  const day = (o: Intl.DateTimeFormatOptions) => c.booking!.startAt.toLocaleDateString("en-IN", o);
  const time = c.booking?.startAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

  const text = [
    ...(c.title ? [c.title, ""] : []),
    c.greeting,
    "",
    c.intro,
    "",
    ...(c.booking
      ? [
          `When: ${day({ weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${time}`,
          `Party: ${c.booking.party}`,
          `Table: ${c.booking.table}`,
          `Reference: ${c.booking.reference}`,
        ]
      : []),
    ...c.rows.map(([k, v]) => `${k}: ${v}`),
    ...(c.note ? ["", c.note] : []),
    "",
    `${c.cta.label}: ${c.cta.href}`,
    "",
    "SmartDine",
    ...(c.reason ? [c.reason] : []),
  ].join("\n");

  const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
  const booking = c.booking
    ? `<table ${table} width="100%" style="margin:24px 0 0;background:#f8efe6;border-radius:12px"><tr>
          <td width="76" style="padding:16px 0 16px 16px;vertical-align:middle">
            <table ${table} width="76" style="background:#ffffff;border:1px solid ${LINE};border-radius:8px;text-align:center">
              <tr><td style="padding:4px 0;background:${EMBER};border-radius:7px 7px 0 0;color:#ffffff;font-size:13px;line-height:20px;font-weight:600">${e(day({ month: "short" }))}</td></tr>
              <tr><td style="padding:6px 0 0;color:${INK};font-size:30px;line-height:34px;font-weight:600">${e(day({ day: "numeric" }))}</td></tr>
              <tr><td style="padding:0 0 8px;color:${MUTED};font-size:13px;line-height:18px">${e(day({ weekday: "short" }))}</td></tr>
            </table>
          </td>
          <td style="padding:16px;vertical-align:middle">
            <div style="color:${INK};font-size:24px;line-height:32px;font-weight:600">${e(time!)}</div>
            <div style="color:${INK};font-size:15px;line-height:24px">${e(c.booking.party)}, table ${e(c.booking.table)}</div>
            <div style="color:${MUTED};font-size:14px;line-height:20px">Reference ${e(c.booking.reference)}</div>
          </td>
        </tr></table>`
    : "";
  const rows = c.rows
    .map(
      ([k, v], i) =>
        `<tr><td width="120" style="padding:12px 12px 12px 0;${i ? `border-top:1px solid ${LINE};` : ""}color:${MUTED};font-size:14px;line-height:22px;vertical-align:top">${e(k)}</td><td style="padding:12px 0;${i ? `border-top:1px solid ${LINE};` : ""}color:${INK};font-size:15px;line-height:22px;vertical-align:top;word-break:break-word">${e(v)}</td></tr>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(c.subject)}</title></head>
<body style="margin:0;padding:0;background:#f2e9df">
<div style="display:none;max-height:0;overflow:hidden">${e(c.intro)}</div>
<table ${table} width="100%" style="background:#f2e9df;font-family:${FONT}"><tr><td align="center" style="padding:32px 12px">
  <table ${table} width="100%" style="max-width:560px;text-align:left">
    <tr><td style="padding:0 4px 20px">
      <table ${table}><tr>
        <td style="padding-right:10px;vertical-align:middle"><img src="cid:${LOGO_CID}" width="40" height="34" alt="" style="display:block;border:0"></td>
        <td style="vertical-align:middle;font-size:22px;line-height:34px;font-weight:800;color:#090f26">Smart<span style="color:#ff4500">Dine</span></td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:32px 28px;background:#fffcf8;border:1px solid ${LINE};border-radius:16px">
      ${c.status ? `<p style="margin:0 0 8px;color:${EMBER};font-size:14px;line-height:20px;font-weight:600">${e(c.status)}</p>` : ""}
      ${c.title ? `<h1 style="margin:0 0 16px;color:#541e1b;font-size:26px;line-height:34px;font-weight:600">${e(c.title)}</h1>` : ""}
      <p style="margin:0 0 4px;color:${INK};font-size:16px;line-height:24px">${e(c.greeting)}</p>
      <p style="margin:0;color:${INK};font-size:16px;line-height:24px">${e(c.intro)}</p>
      ${booking}
      ${rows ? `<table ${table} width="100%" style="margin:12px 0 0">${rows}</table>` : ""}
      <table ${table} style="margin:24px 0 0"><tr><td style="background:${EMBER};border-radius:10px"><a href="${e(c.cta.href)}" style="display:inline-block;padding:12px 24px;color:#ffffff;font-size:16px;line-height:24px;font-weight:600;text-decoration:none">${e(c.cta.label)}</a></td></tr></table>
      ${c.note ? `<p style="margin:20px 0 0;color:${MUTED};font-size:14px;line-height:22px">${e(c.note)}</p>` : ""}
    </td></tr>
    <tr><td style="padding:20px 4px 0;color:${MUTED};font-size:13px;line-height:20px">SmartDine, restaurant reservations in Kochi${c.reason ? `<br>${e(c.reason)}` : ""}</td></tr>
  </table>
</td></tr></table>
</body></html>`;

  return { to: c.to, subject: c.subject, text, html };
}
