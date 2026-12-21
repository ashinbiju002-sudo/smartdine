import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "../Icon";

/** Page heading inside the portal: title, one-line purpose and actions. */
export function PtHead({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="pt-head">
      <div style={{ minWidth: 0 }}>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="pt-head-actions">{actions}</div> : null}
    </div>
  );
}

/** Change against a comparison period. `null` change renders nothing (no baseline to compare). */
export function Delta({ change, lowerIsBetter, title }: { change: number | null | undefined; lowerIsBetter?: boolean; title?: string }) {
  if (change == null || !Number.isFinite(change)) return null;
  const rounded = Math.round(Math.abs(change));
  if (rounded === 0) {
    return (
      <span className="pt-delta flat" title={title}>
        ±0%
      </span>
    );
  }
  const good = lowerIsBetter ? change < 0 : change > 0;
  return (
    <span className={`pt-delta ${good ? "up" : "down"}`} title={title}>
      {change > 0 ? "+" : "−"}
      {rounded}%
    </span>
  );
}

/** Stat card: a label, the figure and what it compares to. Numbers only, no decoration. */
export function Kpi({ label, value, unit, sub, delta, href }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; delta?: ReactNode; href?: string }) {
  const body = (
    <>
      <span className="pt-kpi-label">{label}</span>
      <div className="pt-kpi-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      {sub || delta ? (
        <div className="pt-kpi-sub">
          {delta}
          {sub}
        </div>
      ) : null}
    </>
  );
  return href ? (
    <Link href={href} className="pt-kpi">
      {body}
    </Link>
  ) : (
    <div className="pt-kpi">{body}</div>
  );
}

/** Table label as a small ticket: the portal's signature detail wherever a table appears. */
export function Chit({ label, dark }: { label: string; dark?: boolean }) {
  return (
    <span className={`pt-chit${dark ? " dark" : ""}`} title={`Table ${label}`}>
      {label}
    </span>
  );
}

export function Card({
  title,
  description,
  action,
  children,
  flush,
  footer,
  id,
  className = "",
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  footer?: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <section className={`pt-card ${className}`} id={id}>
      {title ? (
        <div className="pt-card-head">
          <div style={{ minWidth: 0 }}>
            <h2>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      <div className={`pt-card-body${flush ? " tight" : ""}`}>{children}</div>
      {footer ? <div className="pt-card-foot">{footer}</div> : null}
    </section>
  );
}

export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="pt-more">
      {children} <Icon name="arrowRight" />
    </Link>
  );
}

/** Small source label so estimates are never mistaken for live data or AI output. */
export function SourceTag({ kind }: { kind: "hist" | "rule" | "live" }) {
  const label = kind === "hist" ? "Historical average" : kind === "rule" ? "Rule-based" : "Live data";
  return <span className={`pt-tag ${kind}`}>{label}</span>;
}

export function EmptyInline({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="pt-empty-inline">
      <strong>{title}</strong>
      {children}
    </div>
  );
}
