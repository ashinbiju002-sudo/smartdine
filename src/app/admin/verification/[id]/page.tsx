import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtFullDate, fmtHM, fmtTime, sp } from "@/lib/format";
import { adminActionsFor, BUSINESS_TYPES, DOCUMENT_KINDS, DOCUMENTS, parseNotApplicable, type AdminAction, type DocumentKind } from "@/lib/logic/verification";
import { findDuplicates, submissionProblems } from "@/lib/services/verification";
import { decideAction } from "@/app/actions/admin";
import { Icon } from "@/components/Icon";
import { Alert, Flash, PageHeader } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { DocumentLine, Timeline, VerificationBadge } from "@/components/verification/bits";

export const metadata = { title: "Application · Admin" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Decisions that need a written reason, which the partner sees. */
const WITH_REASON: Partial<Record<AdminAction, { label: string; help: string; confirm: string; danger?: boolean }>> = {
  REQUEST_INFO: { label: "Request information", help: "The partner can edit and submit again.", confirm: "The partner is notified and can edit the application again." },
  REJECT: { label: "Reject", help: "The partner sees the reason and may apply again.", confirm: "The partner is notified with your reason.", danger: true },
  SUSPEND: { label: "Suspend", help: "Hides the listing and stops new bookings, payments and QR check-in.", confirm: "The listing is hidden straight away. Existing bookings are kept, and guests can still cancel.", danger: true },
  REVOKE: { label: "Revoke verification", help: "Removes the badge and hides the listing until it is verified again.", confirm: "The badge is removed and the listing is hidden straight away.", danger: true },
  REINSTATE: { label: "Lift suspension", help: "The application goes back under review.", confirm: "The application goes back under review. It is not verified automatically." },
};

export default async function AdminApplicationPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const admin = await requireUser(["ADMIN"]);
  const app = await prisma.partnerApplication.findUnique({ where: { id }, include: { owner: true, restaurant: { include: { _count: { select: { tables: true, menuItems: true, reservations: true } }, photos: { take: 6 } } } } });
  if (!app) notFound();
  const [allDocs, events] = await Promise.all([
    prisma.partnerDocument.findMany({ where: { applicationId: id }, orderBy: { uploadedAt: "desc" } }),
    prisma.verificationEvent.findMany({ where: { applicationId: id }, orderBy: { createdAt: "desc" } }),
  ]);
  const docs = allDocs.filter((d) => !d.removedAt);
  const older = allDocs.filter((d) => d.removedAt && !d.purgedAt);
  const duplicates = await findDuplicates(app, docs);
  const problems = Object.values(submissionProblems(app, app.owner, docs)).flat();
  const na = parseNotApplicable(app.notApplicable);
  const actions = adminActionsFor(app.status);
  const viewing = allDocs.find((d) => d.id === sp(query, "doc") && !d.purgedAt);
  const here = `/admin/verification/${id}`;
  const own = app.ownerId === admin.id;

  const facts = (rows: [string, ReactNode][]) => (
    <dl className="vf-facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="muted">Not given</span>}</dd></div>)}</dl>
  );
  const hidden = (action: AdminAction) => (<><input type="hidden" name="applicationId" value={id} /><input type="hidden" name="action" value={action} /></>);

  return (
    <>
      <nav aria-label="Breadcrumb"><Link href="/admin/verification" className="muted">All applications</Link></nav>
      <PageHeader title={app.name || "Unnamed draft"} subtitle={<><VerificationBadge status={app.status} /> {app.submittedAt ? `Submitted ${`${fmtFullDate(app.submittedAt)}, ${fmtTime(app.submittedAt)}`}` : "Not submitted yet"}{app.submissions > 1 ? `, ${app.submissions} times` : ""}</>} />
      <Flash ok={sp(query, "ok")} error={sp(query, "error")} />

      {duplicates.length ? (
        <Alert tone="warn">
          <strong>Possible duplicates</strong>
          <ul className="vf-problems">
            {duplicates.map((d) => (
              <li key={d.key}>
                {d.applicationId ? <Link href={`/admin/verification/${d.applicationId}`}>{d.name}</Link> : d.name} ({d.detail}): {d.reasons.join(", ")}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="vf-admin">
        <div className="stack">
          <section className="card">
            <h2>Documents</h2>
            <p className="hint">Each time you open a document, it is recorded in the activity log.</p>
            {viewing ? (
              <div className="vf-viewer" id="viewer">
                <div className="row-between">
                  <strong>{DOCUMENTS[viewing.kind as DocumentKind].label}</strong>
                  <Link href={here} scroll={false}>Close</Link>
                </div>
                {viewing.mime === "application/pdf" ? (
                  <a className="btn btn-ghost" href={`/documents/${viewing.id}`} target="_blank" rel="noreferrer">Open PDF in a new tab</a>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/documents/${viewing.id}`} alt={`${DOCUMENTS[viewing.kind as DocumentKind].label}: ${viewing.fileName}`} />
                )}
              </div>
            ) : null}
            <div className="vf-doc">
              {DOCUMENT_KINDS.map((kind) => {
                const own = docs.filter((d) => d.kind === kind);
                if (!own.length && kind === "OTHER") return null;
                return (
                  <div key={kind}>
                    <small className="vf-doc-kind">{DOCUMENTS[kind].label}</small>
                    {own.length ? own.map((d) => <DocumentLine key={d.id} doc={d} href={`${here}?doc=${d.id}#viewer`} />) : na[kind] ? <p style={{ margin: 0 }}>Partner says it does not apply: {na[kind]}</p> : <p className="muted" style={{ margin: 0 }}>Not provided</p>}
                  </div>
                );
              })}
              {older.length ? (
                <details className="vf-more">
                  <summary>Replaced and removed files ({older.length})</summary>
                  {older.map((d) => <DocumentLine key={d.id} doc={d} href={`${here}?doc=${d.id}#viewer`} />)}
                </details>
              ) : null}
            </div>
          </section>
          <section className="card">
            <h2>Restaurant</h2>
            {facts([
              ["Business type", BUSINESS_TYPES[app.businessType]], ["Address", [app.addressLine, app.area, app.city, app.state, app.pincode].filter(Boolean).join(", ")],
              ["Map location", app.latitude !== null && app.longitude !== null ? <a href={`https://www.openstreetmap.org/?mlat=${app.latitude}&mlon=${app.longitude}#map=17/${app.latitude}/${app.longitude}`} target="_blank" rel="noreferrer">Open map</a> : ""],
              ["Phone", app.contactPhone], ["Email", app.contactEmail], ["Cuisines", app.cuisines], ["Hours", app.name ? `${fmtHM(app.openTime)} to ${fmtHM(app.closeTime)}` : ""],
              ["Website", app.website ? <a href={app.website} target="_blank" rel="noreferrer nofollow">{app.website}</a> : "None"],
              ["Listing", app.restaurant ? <><Link href={`/restaurants/${app.restaurant.id}`}>Preview</Link>, {app.restaurant._count.tables} tables, {app.restaurant._count.menuItems} dishes, {app.restaurant._count.reservations} bookings</> : "Not created yet"],
            ])}
            {app.restaurant?.photos.length ? (
              <ul className="vf-photos" style={{ marginTop: 16 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {app.restaurant.photos.map((p, i) => <li key={p.id}><img src={p.url} alt={`Restaurant photo ${i + 1}`} loading="lazy" /></li>)}
              </ul>
            ) : null}
          </section>
          <section className="card">
            <h2>Applicant</h2>
            {facts([
              ["Name", app.owner.name], ["Role", app.designation === "OWNER" ? "Owner" : app.designation ? "Authorised representative" : ""],
              ["Email", <>{app.owner.email} <span className={`badge ${app.owner.emailVerifiedAt ? "badge-green" : "badge-amber"}`}>{app.owner.emailVerifiedAt ? "Verified" : "Not verified"}</span></>],
              ["Mobile", app.owner.phone ? <>{app.owner.phone} <span className="badge badge-amber">Not verified by SMS</span></> : ""],
              ["Account created", fmtFullDate(app.owner.createdAt)], ["Terms accepted", app.termsAcceptedAt ? `Version ${app.termsVersion}, ${`${fmtFullDate(app.termsAcceptedAt)}, ${fmtTime(app.termsAcceptedAt)}`}` : ""],
            ])}
          </section>
        </div>

        <aside className="stack">
          <section className="card">
            <h2>Decision</h2>
            {own ? <p className="muted">You cannot review your own application.</p> : (
              <div className="vf-decide">
                {actions.includes("START_REVIEW") ? (
                  <form action={decideAction}>{hidden("START_REVIEW")}<ConfirmSubmit className="btn btn-block">Start review</ConfirmSubmit><p className="hint">Locks the application and tells the partner.</p></form>
                ) : null}
                {actions.includes("APPROVE") && !app.owner.emailVerifiedAt ? (
                  <p className="hint">The email and mobile number are not verified. Call the restaurant on a number you find independently before approving.</p>
                ) : null}
                {actions.includes("APPROVE") ? (
                  <form action={decideAction}>
                    {hidden("APPROVE")}
                    {problems.length ? <Alert tone="warn"><ul className="vf-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul></Alert> : null}
                    {duplicates.length ? <label className="check"><input type="checkbox" name="duplicatesChecked" required /> <span>I checked the possible duplicates</span></label> : null}
                    <ConfirmSubmit className="btn btn-block" disabled={problems.length > 0} title="Approve this restaurant?" confirm={`${app.name} is listed straight away with the SmartDine Verified badge.`} confirmLabel="Approve and list">Approve</ConfirmSubmit>
                  </form>
                ) : null}
                {actions.filter((a) => WITH_REASON[a]).map((a) => {
                  const w = WITH_REASON[a]!;
                  return (
                    <details key={a} className="vf-more">
                      <summary>{w.label}</summary>
                      <form action={decideAction}>
                        {hidden(a)}
                        <p className="hint">{w.help}</p>
                        {a === "REQUEST_INFO" ? (
                          <fieldset className="vf-checks">
                            <legend className="vf-label">Documents to add or replace</legend>
                            {DOCUMENT_KINDS.map((k) => <label key={k} className="check"><input type="checkbox" name="requested" value={k} /> <span>{DOCUMENTS[k].label}</span></label>)}
                          </fieldset>
                        ) : null}
                        <div className="field">
                          <label htmlFor={`reason-${a}`}>Reason, shown to the partner</label>
                          <textarea id={`reason-${a}`} name="reason" required minLength={5} maxLength={500} />
                        </div>
                        <ConfirmSubmit className={`btn btn-block ${w.danger ? "btn-danger" : "btn-ghost"}`} title={`${w.label}?`} confirm={w.confirm} confirmLabel={w.label} danger={w.danger}>{w.label}</ConfirmSubmit>
                      </form>
                    </details>
                  );
                })}
              </div>
            )}
          </section>
          <section className="card"><h2>History</h2><Timeline events={events} showNames /></section>
        </aside>
      </div>
      {app.status === "PENDING" ? <p className="muted row-tight"><Icon name="info" width={16} height={16} /> Start the review before you approve, reject or request information.</p> : null}
    </>
  );
}
