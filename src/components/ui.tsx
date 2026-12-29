import { isPro } from "@/lib/logic/plan";
import type { ReactNode } from "react";
import { timeAgo } from "@/lib/format";
import { isVerified } from "@/lib/logic/verification";
import { Icon } from "./Icon";
import { Toast } from "./Toast";

/** Success / error feedback after a form submit. Rendered as a toast. */
export function Flash({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return <Toast kind={error ? "error" : "ok"} message={(error ?? ok)!} />;
}

/** Inline alert box (for persistent page-level messages). */
export function Alert({ tone = "info", children, icon }: { tone?: "info" | "ok" | "warn" | "error"; children: ReactNode; icon?: string }) {
  const defaultIcon = { info: "info", ok: "checkCircle", warn: "alert", error: "xCircle" }[tone];
  return (
    <div className={`alert alert-${tone}`} role={tone === "error" ? "alert" : undefined}>
      <Icon name={icon ?? defaultIcon} />
      <div>{children}</div>
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  CONFIRMED: "badge-green",
  APPROVED: "badge-green",
  ACTIVE: "badge-green",
  SERVED: "badge-green",
  COMPLETED: "badge-blue",
  SEATED: "badge-blue",
  CHECKED_IN: "badge-green",
  READY: "badge-blue",
  CONVERTED: "badge-blue",
  ACCEPTED: "badge-green",
  PICKED_UP: "badge-blue",
  PENDING: "badge-amber",
  DRAFT: "",
  WAITING: "badge-amber",
  OFFERED: "badge-gold",
  NOTIFIED: "badge-gold",
  PREPARING: "badge-gold",
  OPEN: "badge-amber",
  ORDERED: "badge-green",
  CLAIMED: "badge-gold",
  CANCELLED: "badge-red",
  REJECTED: "badge-red",
  SUSPENDED: "badge-red",
  EXPIRED: "badge-red",
  DECLINED: "badge-red",
  FAILED: "badge-red",
  NO_SHOW: "badge-red",
  RESOLVED: "badge-blue",
  PAUSED: "badge-amber",
};

export function StatusBadge({ status }: { status: string }) {
  const label = status.replaceAll("_", " ").toLowerCase();
  return (
    <span className={`badge ${STATUS_TONE[status] ?? ""}`}>
      <span className="status-dot" aria-hidden />
      {label}
    </span>
  );
}

/**
 * Business rule 6: every wait / prep / crowd figure is labelled as an estimate with its basis
 * and freshness, so it is never mistaken for live data.
 */
export function Estimate({ children, basis, updatedAt }: { children: ReactNode; basis: string; updatedAt?: Date | null }) {
  return (
    <span className="estimate">
      <span className="tag">Estimate</span>
      <span>{children}</span>
      <small>
        {basis}
        {updatedAt ? ` · updated ${timeAgo(updatedAt)}` : ""}
      </small>
    </span>
  );
}

export function Empty({ children, icon = "utensils", title, action }: { children?: ReactNode; icon?: string; title?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      {title ? <strong>{title}</strong> : null}
      {children ? <div>{children}</div> : null}
      {action ? <div style={{ marginTop: 6 }}>{action}</div> : null}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action ? <div className="row">{action}</div> : null}
    </div>
  );
}

export function AllergyCaveat() {
  return (
    <Alert tone="warn">
      Allergen flags use ingredient data entered by each restaurant. Dishes without ingredient data are marked
      &ldquo;allergen data not provided&rdquo; and are never treated as safe. If you have a severe allergy, always confirm
      directly with restaurant staff.
    </Alert>
  );
}

export function Stars({ value, label }: { value: number; label?: string }) {
  const full = Math.round(value);
  return (
    <span className="stars" role="img" aria-label={label ?? `${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon key={i} name="star" className={i <= full ? "on" : "off"} />
      ))}
    </span>
  );
}

export function RatingPill({ rating, count }: { rating: number; count: number }) {
  if (!count) return <span className="badge badge-solid">New</span>;
  return (
    <span className="rating-pill" title={`${rating.toFixed(1)} from ${count} ratings`}>
      <Icon name="star" />
      {rating.toFixed(1)}
    </span>
  );
}

/**
 * Shown only after an administrator approved the business details. Without `r` it always renders.
 * It describes SmartDine's own check and nothing more: not a government certificate or a food safety rating.
 */
export function VerifiedBadge({ r, compact }: { r?: { status: string; verifiedAt: Date | null }; compact?: boolean }) {
  if (r && !isVerified(r)) return null;
  return (
    <span className="verified-badge" title="SmartDine checked this restaurant's business details. It is not a government certification or a guarantee of food quality or safety.">
      <Icon name="shield" /> {compact ? <><span className="sr-only">SmartDine </span>Verified</> : "SmartDine Verified"}
    </span>
  );
}

/** The restaurant pays for SmartDine Pro. Says nothing about quality, unlike the Verified badge. */
export function ProBadge({ r }: { r: { proUntil: Date | null } }) {
  if (!isPro(r)) return null;
  return (
    <span className="badge badge-gold" title="This restaurant subscribes to SmartDine Pro">
      Pro
    </span>
  );
}

export function Stat({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: ReactNode; icon?: string }) {
  return (
    <div className="card stat">
      <div className="label">
        {icon ? (
          <span className="ic">
            <Icon name={icon} />
          </span>
        ) : null}
        {label}
      </div>
      <div className="value">{value}</div>
      {sub ? <div className="sub">{sub}</div> : null}
    </div>
  );
}

/** Restaurant cover photo with a typographic fallback when none is set. */
export function Cover({ src, alt, name, eager }: { src?: string | null; alt: string; name: string; eager?: boolean }) {
  if (!src) {
    return (
      <div className="media-fallback" aria-hidden>
        {name.slice(0, 1)}
      </div>
    );
  }
  // Plain <img>: images are local files or partner-supplied https URLs; no optimiser dependency needed.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" />;
}

export function DietMark({ diet }: { diet: string }) {
  const cls = diet === "NON_VEG" ? "nonveg" : diet === "VEGAN" ? "vegan" : "veg";
  const label = diet === "NON_VEG" ? "Non-vegetarian" : diet === "VEGAN" ? "Vegan" : "Vegetarian";
  return <span className={`diet-mark ${cls}`} role="img" aria-label={label} title={label} />;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}
