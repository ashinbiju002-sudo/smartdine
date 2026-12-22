import type { PartnerDocument, VerificationEvent } from "@prisma/client";
import { fmtFullDate, fmtTime } from "@/lib/format";
import { DOCUMENTS, isExpired, reminderDue, STATUS_LABEL, type DocumentKind, type VerificationStatus } from "@/lib/logic/verification";
import { Icon } from "../Icon";

const TONE: Record<VerificationStatus, string> = { NOT_SUBMITTED: "", DRAFT: "", PENDING: "badge-amber", UNDER_REVIEW: "badge-blue", INFO_REQUIRED: "badge-gold", VERIFIED: "badge-green", REJECTED: "badge-red", SUSPENDED: "badge-red" };

export function VerificationBadge({ status }: { status: string }) {
  const s = status as VerificationStatus;
  return (
    <span className={`badge ${TONE[s] ?? ""}`}>
      <span className="status-dot" aria-hidden />
      {STATUS_LABEL[s] ?? status}
    </span>
  );
}

const ACTION: Record<string, string> = {
  SUBMITTED: "Application submitted",
  RESUBMITTED: "Application submitted again",
  START_REVIEW: "Review started",
  APPROVE: "Approved and verified",
  REQUEST_INFO: "More information requested",
  REJECT: "Not approved",
  SUSPEND: "Suspended",
  REVOKE: "Verification withdrawn",
  REINSTATE: "Suspension lifted",
  DETAILS_CHANGED: "Listing details changed",
};

/** Newest first. Partners see "SmartDine" instead of an administrator's name. */
export function Timeline({ events, showNames }: { events: VerificationEvent[]; showNames?: boolean }) {
  if (!events.length) return <p className="muted" style={{ margin: 0 }}>Nothing yet. Each step appears here with its date.</p>;
  return (
    <ol className="vf-timeline">
      {events.map((e) => (
        <li key={e.id}>
          <strong>{ACTION[e.action] ?? e.action}</strong>
          <small>
            <time dateTime={e.createdAt.toISOString()}>{fmtFullDate(e.createdAt)}, {fmtTime(e.createdAt)}</time>, {e.actorRole === "ADMIN" && !showNames ? "SmartDine" : e.actorName}
          </small>
          {e.reason ? <p>{e.reason}</p> : null}
        </li>
      ))}
    </ol>
  );
}

export function DocumentState({ doc }: { doc: PartnerDocument }) {
  if (doc.status === "REPLACE") return <span className="badge badge-gold">Replacement needed</span>;
  if (isExpired(doc.expiresOn)) return <span className="badge badge-red">Expired</span>;
  if (doc.expiresOn && reminderDue(doc.expiresOn, null) !== null) return <span className="badge badge-amber">Expires soon</span>;
  return doc.status === "ACCEPTED" ? <span className="badge badge-green">Accepted</span> : <span className="badge">Uploaded</span>;
}

export function DocumentLine({ doc, href = `/documents/${doc.id}` }: { doc: PartnerDocument; href?: string }) {
  const kind = DOCUMENTS[doc.kind as DocumentKind];
  return (
    <div className="vf-file">
      <span className="vf-thumb is-pdf" aria-hidden>
        <Icon name={doc.mime === "application/pdf" ? "receipt" : "image"} />
      </span>
      <span className="grow">
        <a href={href} target={href.startsWith("/documents/") ? "_blank" : undefined} rel="noreferrer">
          {doc.fileName}
        </a>
        <small>
          {[doc.number && `${kind?.numberLabel ?? "Number"}: ${doc.number}`, doc.expiresOn && `valid until ${fmtFullDate(doc.expiresOn)}`, `uploaded ${fmtFullDate(doc.uploadedAt)}`].filter(Boolean).join(" · ")}
        </small>
      </span>
      <DocumentState doc={doc} />
    </div>
  );
}
