"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Icon } from "../Icon";
import { Chit } from "./ui";
import { StatusBadge } from "../ui";

export interface ResRow {
  id: string;
  ref: string;
  at: number; // epoch ms
  time: string;
  until: string;
  /** Guest-reported delay, e.g. "+20 min · reported 18:42"; null when on time. */
  late: string | null;
  name: string;
  initials: string;
  phone: string | null;
  party: number;
  table: string;
  tableInfo: string;
  preorder: string | null;
  /** Online payment state, e.g. "Paid ₹1,240" or "Deposit due ₹400"; null when nothing is owed online. */
  payment: string | null;
  paidInFull: boolean;
  status: string;
  notes: string;
  allergies: string;
  badge?: string | null;
  actions: ReactNode;
}

const STATUS_ORDER = ["CHECKED_IN", "SEATED", "CONFIRMED", "COMPLETED", "NO_SHOW", "CANCELLED"];
const FILTERS = [
  { key: "ALL", label: "All" },
  { key: "CONFIRMED", label: "Upcoming" },
  { key: "CHECKED_IN", label: "Checked in" },
  { key: "SEATED", label: "Seated" },
  { key: "COMPLETED", label: "Completed" },
  { key: "CANCELLED", label: "Cancelled" },
  { key: "NO_SHOW", label: "No-show" },
] as const;
type SortKey = "time" | "party" | "status" | "name";

/** Reservation list with client-side search, status filter, sorting and pagination. */
export function ReservationTable({
  rows,
  pageSize = 10,
  initialQuery = "",
  initialStatus = "ALL",
  emptyTitle = "No reservations",
  emptyText,
}: {
  rows: ResRow[];
  pageSize?: number;
  initialQuery?: string;
  initialStatus?: string;
  emptyTitle?: string;
  emptyText?: string;
}) {
  const [q, setQ] = useState(initialQuery);
  const [status, setStatus] = useState<string>(FILTERS.some((f) => f.key === initialStatus) ? initialStatus : "ALL");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "time", dir: 1 });
  const [page, setPage] = useState(0);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: rows.length };
    for (const r of rows) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^sd-/, "");
    const list = rows.filter(
      (r) =>
        (status === "ALL" || r.status === status) &&
        (!needle || r.name.toLowerCase().includes(needle) || (r.phone ?? "").includes(needle) || r.ref.toLowerCase().includes(needle) || r.table.toLowerCase() === needle),
    );
    const cmp: Record<SortKey, (a: ResRow, b: ResRow) => number> = {
      time: (a, b) => a.at - b.at,
      party: (a, b) => a.party - b.party || a.at - b.at,
      status: (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.at - b.at,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...list].sort((a, b) => cmp[sort.key](a, b) * sort.dir);
  }, [rows, q, status, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * pageSize, current * pageSize + pageSize);

  function th(key: SortKey, label: string, className?: string) {
    const active = sort.key === key;
    return (
      <th className={className} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button type="button" className="pt-th-sort" onClick={() => setSort({ key, dir: active ? ((-sort.dir) as 1 | -1) : 1 })}>
          {label}
          <Icon name={active ? (sort.dir === 1 ? "arrowUp" : "arrowDown") : "sort"} />
        </button>
      </th>
    );
  }

  return (
    <div>
      <div className="pt-toolbar" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
        <div className="input-icon" role="search">
          <Icon name="search" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            placeholder="Guest, phone, table or SD- ref"
            aria-label="Search reservations"
          />
        </div>
        <div className="pt-seg" role="group" aria-label="Filter by status">
          {FILTERS.filter((f) => f.key === "ALL" || counts[f.key]).map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={status === f.key}
              onClick={() => {
                setStatus(f.key);
                setPage(0);
              }}
            >
              {f.label} <span className="pt-num" style={{ opacity: 0.7 }}>{counts[f.key] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="pt-empty-inline">
          <strong>{rows.length ? "No reservations match" : emptyTitle}</strong>
          {rows.length ? "Try another name, phone number or status." : emptyText}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data pt-cards">
            <thead>
              <tr>
                {th("time", "Time")}
                {th("name", "Guest")}
                {th("party", "Party", "num")}
                <th>Table</th>
                <th>Pre-order &amp; payment</th>
                {th("status", "Status")}
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td data-cell="meta" data-label="Time" className="pt-nowrap">
                    <strong className="pt-num">{r.time}</strong>
                    {r.late ? (
                      <small className="late-note" title="Reported by the guest">
                        {r.late}
                      </small>
                    ) : null}
                    <small style={{ display: "block" }} className="pt-hide-sm">
                      until {r.until}
                    </small>
                  </td>
                  <td data-cell="main">
                    <div className="pt-guest">
                      <span className="pt-avatar sm" aria-hidden>
                        {r.initials}
                      </span>
                      <div>
                        <strong title={r.name}>
                          {r.name}
                          {r.badge ? <span className="pt-regular">{r.badge}</span> : null}
                        </strong>
                        <small>
                          {r.ref}
                          {r.phone ? ` · ${r.phone}` : ""}
                        </small>
                        {r.allergies ? <small style={{ color: "var(--red)" }}>Allergies: {r.allergies}</small> : null}
                        {r.notes ? (
                          <small style={{ color: "var(--ink-2)", whiteSpace: "normal" }} title={r.notes}>
                            “{r.notes.length > 70 ? `${r.notes.slice(0, 70)}…` : r.notes}”
                          </small>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td data-cell="meta" data-label="Party" className="num pt-num">
                    {r.party}
                  </td>
                  <td data-cell="meta" data-label="Table" className="pt-nowrap">
                    <Chit label={r.table} />
                    <small style={{ display: "block" }} className="pt-hide-sm">
                      {r.tableInfo}
                    </small>
                  </td>
                  <td data-cell="meta" data-label="Pre-order & payment" className="pt-nowrap">
                    {r.preorder ? (
                      <span className="badge badge-blue">
                        <Icon name="receipt" /> {r.preorder}
                      </span>
                    ) : (
                      <small>None</small>
                    )}
                    {r.payment ? (
                      <small style={{ display: "block", color: r.paidInFull ? "var(--green)" : "var(--muted)" }} className="pt-num">
                        {r.payment}
                      </small>
                    ) : null}
                  </td>
                  <td data-cell="meta" data-label="Status">
                    <StatusBadge status={r.status} />
                  </td>
                  <td data-cell="menu">{r.actions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > pageSize ? (
        <div className="pt-card-foot">
          <span className="pt-num">
            {current * pageSize + 1}–{Math.min(filtered.length, (current + 1) * pageSize)} of {filtered.length}
          </span>
          <div className="pt-pager">
            <button type="button" className="btn btn-ghost btn-sm btn-icon" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page">
              <Icon name="chevronLeft" />
            </button>
            <span className="pt-num" style={{ fontSize: "0.8rem" }}>
              Page {current + 1} of {pages}
            </span>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page">
              <Icon name="chevronRight" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
