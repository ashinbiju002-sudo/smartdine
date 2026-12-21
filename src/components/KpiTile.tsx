import type { ReactNode } from "react";
import { inr } from "@/lib/format";
import { Icon } from "./Icon";

type Fmt = "inr" | "int" | "pct" | "min";

function fmt(v: number, f: Fmt): string {
  if (f === "inr") return inr(v);
  if (f === "pct") return `${v.toFixed(1).replace(/\.0$/, "")}%`;
  if (f === "min") return `${Math.round(v)} min`;
  return Math.round(v).toLocaleString("en-IN");
}

/**
 * KPI tile with the change against the previous equal-length window.
 * `lowerIsBetter` flips the good/bad tone (e.g. cancellation rate). No change is shown when the
 * previous window had no data (a % change from zero is meaningless).
 */
export function KpiTile({
  label,
  icon,
  value,
  previous,
  change,
  format = "int",
  lowerIsBetter,
  periodLabel,
  sub,
}: {
  label: string;
  /** Optional: the partner portal shows numbers only. */
  icon?: string;
  value: number;
  previous?: number;
  change?: number | null;
  format?: Fmt;
  lowerIsBetter?: boolean;
  periodLabel?: string;
  sub?: ReactNode;
}) {
  const good = change == null || change === 0 ? null : lowerIsBetter ? change < 0 : change > 0;
  return (
    <div className="card stat">
      <span className="label">
        {icon ? (
          <span className="ic">
            <Icon name={icon} />
          </span>
        ) : null}
        {label}
      </span>
      <span className="value">{fmt(value, format)}</span>
      <span className="sub">
        {change != null ? (
          <span
            className={`badge ${good == null ? "" : good ? "badge-green" : "badge-red"}`}
            title={previous != null ? `Previous period: ${fmt(previous, format)}` : undefined}
          >
            {change > 0 ? "+" : change < 0 ? "−" : "±"}{Math.abs(change).toFixed(1).replace(/\.0$/, "")}%
          </span>
        ) : previous != null ? (
          <span className="badge" title="No data in the previous period to compare against">
            new
          </span>
        ) : null}{" "}
        {sub ?? periodLabel}
      </span>
    </div>
  );
}
