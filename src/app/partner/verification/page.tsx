import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtFullDate, sp } from "@/lib/format";
import { canEdit, DOCUMENTS, STATUS_LABEL, STATUS_NEXT, type DocumentKind, type VerificationStatus } from "@/lib/logic/verification";
import { ensureApplication, submissionProblems } from "@/lib/services/verification";
import { Icon } from "@/components/Icon";
import { Flash, VerifiedBadge } from "@/components/ui";
import { Card, PtHead } from "@/components/partner/ui";
import { DocumentLine, Timeline } from "@/components/verification/bits";

export const metadata = { title: "Verification · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const ICON: Record<VerificationStatus, string> = { NOT_SUBMITTED: "shield", DRAFT: "edit", PENDING: "hourglass", UNDER_REVIEW: "search", INFO_REQUIRED: "alert", VERIFIED: "checkCircle", REJECTED: "xCircle", SUSPENDED: "lock" };

export default async function PartnerVerificationPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["PARTNER"]);
  const app = await ensureApplication(user);
  const [docs, events, restaurant] = await Promise.all([
    prisma.partnerDocument.findMany({ where: { applicationId: app.id, removedAt: null }, orderBy: { uploadedAt: "asc" } }),
    prisma.verificationEvent.findMany({ where: { applicationId: app.id }, orderBy: { createdAt: "desc" } }),
    app.restaurantId ? prisma.restaurant.findUnique({ where: { id: app.restaurantId }, include: { _count: { select: { tables: true, menuItems: true } } } }) : null,
  ]);
  const status = app.status as VerificationStatus;
  const editable = canEdit(status);
  const left = editable ? Object.entries(submissionProblems(app, user, docs)).filter(([, p]) => p.length).map(([k]) => k) : [];
  const listed = restaurant?.status === "APPROVED";
  const asked = app.requestedKinds.split(",").filter(Boolean) as DocumentKind[];

  return (
    <>
      <PtHead title="Verification" description="SmartDine reviews every new restaurant before it is listed." />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      <section className={`vf-status is-${status.toLowerCase().replaceAll("_", "-")}`} aria-label="Application status">
        <span className="vf-status-ic" aria-hidden><Icon name={ICON[status]} /></span>
        <div className="grow">
          <h2>{STATUS_LABEL[status]}</h2>
          <p>{STATUS_NEXT[status]}</p>
          {listed && status !== "VERIFIED" ? <p>Your restaurant was listed before verification was introduced. It stays listed and bookable; completing this adds the Verified badge.</p> : null}
          {app.decisionNote ? <blockquote><strong>Reason from SmartDine</strong>{app.decisionNote}</blockquote> : null}
          {asked.length && editable ? <p>Requested: {asked.map((k) => DOCUMENTS[k].label).join(", ")}.</p> : null}
          {status === "VERIFIED" ? <p><VerifiedBadge /></p> : null}
          <div className="row">
            {editable ? <ButtonLink className="btn" href="/partner/onboarding">{app.submissions ? "Update application" : status === "NOT_SUBMITTED" ? "Start verification" : "Continue application"}</ButtonLink> : null}
            {status === "VERIFIED" && restaurant ? <ButtonLink className="btn btn-ghost" href={`/restaurants/${restaurant.id}`}>View public page</ButtonLink> : null}
          </div>
          {editable && left.length ? <small>Still to complete: {left.join(", ")}.</small> : null}
        </div>
      </section>

      <div className="pt-grid-2">
        <Card title="Timeline" description={app.submittedAt ? `Last submitted ${fmtFullDate(app.submittedAt)}` : undefined}>
          <Timeline events={events} />
        </Card>
        <div className="pt-stack">
          {restaurant && !listed && status !== "SUSPENDED" ? (
            <Card title="While you wait" description="Prepare these now so you can take bookings as soon as you are approved.">
              <ul className="vf-prep">
                <li><Icon name={restaurant._count.tables ? "checkCircle" : "table"} /><Link href="/partner/tables">Floor and tables</Link><small>{restaurant._count.tables ? `${restaurant._count.tables} added` : "None yet"}</small></li>
                <li><Icon name={restaurant._count.menuItems ? "checkCircle" : "book"} /><Link href="/partner/menu">Menu and prices</Link><small>{restaurant._count.menuItems ? `${restaurant._count.menuItems} dishes` : "None yet"}</small></li>
                <li><Icon name={restaurant.imageUrl ? "checkCircle" : "image"} /><Link href="/partner/settings">Profile and booking rules</Link><small>{restaurant.imageUrl ? "Cover photo set" : "No cover photo yet"}</small></li>
              </ul>
            </Card>
          ) : null}
          <Card title="Documents">
            {docs.length ? <div className="vf-doc">{docs.map((d) => <div key={d.id}><small className="vf-doc-kind">{DOCUMENTS[d.kind as DocumentKind].label}</small><DocumentLine doc={d} /></div>)}</div> : <p className="muted" style={{ margin: 0 }}>No documents uploaded.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
