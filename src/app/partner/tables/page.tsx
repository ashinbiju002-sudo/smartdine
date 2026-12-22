import Link from "next/link";
import { prisma } from "@/lib/db";
import { ON_SITE_STATUSES } from "@/lib/logic/status";
import { requirePartner } from "@/lib/auth";
import { fmtTime, sp } from "@/lib/format";
import { toDateInput } from "@/lib/logic/time";
import { STATE_LABEL, countStates, tableStates, type TableState } from "@/lib/partner/floor";
import { addTableAction, toggleTableAction, updateTableAction } from "@/app/actions/partner";
import { FloorEditor } from "@/components/FloorEditor";
import { loadInterior } from "@/lib/interior/load";
import { Icon } from "@/components/Icon";
import { Flash } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { Card, EmptyInline, Kpi, PtHead } from "@/components/partner/ui";

export const metadata = { title: "Floor & tables · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const STATE_BADGE: Record<TableState, string> = { available: "badge-green", reserved: "badge-blue", occupied: "badge-amber", inactive: "" };
const TO_EDITOR: Record<TableState, "occupied" | "soon" | "free"> = { available: "free", reserved: "soon", occupied: "occupied", inactive: "free" };

export default async function PartnerTablesPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant } = await requirePartner();
  const now = new Date();
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const [tables, bookings] = await Promise.all([
    prisma.restaurantTable.findMany({ where: { restaurantId: restaurant.id }, orderBy: [{ zone: "asc" }, { label: "asc" }] }),
    prisma.reservation.findMany({
      where: {
        restaurantId: restaurant.id,
        OR: [
          { status: { in: ON_SITE_STATUSES }, startAt: { gte: new Date(now.getTime() - 12 * 3_600_000) } },
          { status: "CONFIRMED", endAt: { gt: now }, startAt: { lt: endOfDay } },
        ],
      },
      include: { customer: { select: { name: true } } },
      orderBy: { startAt: "asc" },
    }),
  ]);
  const floorTables = tables.map((t) => ({ id: t.id, label: t.label, capacity: t.capacity, zone: t.zone, posX: t.posX, posY: t.posY, active: t.active, shape: t.shape, features: t.features }));
  // Partners see their own working draft of the interior (diners only see the published one).
  const interior = await loadInterior(restaurant.id, floorTables, "draft");
  const states = tableStates(tables, bookings, now);
  const sc = countStates(states);
  const active = tables.filter((t) => t.active);
  const seats = active.reduce((s, t) => s + t.capacity, 0);
  const zones = [...new Set(["Window", "Main hall", "Family", "Terrace", "Private", ...tables.map((t) => t.zone)])];
  const live = Object.fromEntries(Object.entries(states).map(([id, s]) => [id, TO_EDITOR[s]]));
  const byZone = new Map<string, typeof tables>();
  for (const t of tables) byZone.set(t.zone, [...(byZone.get(t.zone) ?? []), t]);

  return (
    <>
      <PtHead
        title="Floor & tables"
        description="Live table status, the floor plan diners see, and table capacity"
        actions={
          <a href="#add-table" className="btn">
            <Icon name="plus" /> Add table
          </a>
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="pt-kpis">
        <Kpi label="Available" value={sc.available} sub={`of ${active.length} tables in service`} />
        <Kpi label="Reserved (next 2 h)" value={sc.reserved} />
        <Kpi label="Occupied" value={sc.occupied} />
        <Kpi label="Seats in service" value={seats} sub={active.length ? `largest table seats ${Math.max(...active.map((t) => t.capacity))}` : "no tables yet"} />
      </div>

      {tables.length === 0 ? (
        <Card title="No tables yet">
          <EmptyInline title="Diners cannot book until you add tables">Add your first table below; it appears on the floor plan automatically.</EmptyInline>
        </Card>
      ) : (
        <Card title="Floor plan" description="Drag tables to match your room. Colours show live status.">
          <FloorEditor tables={floorTables} live={live} zones={zones} interior={interior.doc} />
          <p className="muted" style={{ margin: "10px 0 0", fontSize: "0.82rem" }}>
            Walls, windows and décor come from your <Link href="/partner/interior">interior design</Link>
            {interior.source === "default" ? " (a starter room until you save one)" : interior.hasDraftChanges ? " (showing your unpublished draft)" : ""}.
          </p>
        </Card>
      )}

      <Card
          title="Tables"
          description="Edit label, seats and area, or take a table out of service"
          flush
          footer={
            <form action={addTableAction} id="add-table" className="pt-toolbar" style={{ alignItems: "flex-end", width: "100%" }}>
              <strong style={{ color: "var(--ink)", alignSelf: "center" }}>Add a table</strong>
              <div>
                <label htmlFor="label">Label</label>
                <input id="label" name="label" type="text" required maxLength={20} placeholder={`T${tables.length + 1}`} style={{ width: 110 }} />
              </div>
              <div>
                <label htmlFor="capacity">Seats</label>
                <input id="capacity" name="capacity" type="number" min={1} max={20} required defaultValue={4} style={{ width: 90 }} />
              </div>
              <ConfirmSubmit className="btn" pendingLabel="Adding…">
                <Icon name="plus" /> Add table
              </ConfirmSubmit>
              <small className="grow" style={{ minWidth: 220, alignSelf: "center" }}>
                New tables take the first free spot on the floor plan. Seats cannot drop below an upcoming booking&apos;s party size.
              </small>
            </form>
          }
        >
          {tables.length === 0 ? (
            <EmptyInline title="No tables yet" />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Seats</th>
                    <th>Area</th>
                    <th>Status</th>
                    <th>Next booking today</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...byZone.values()].flat().map((t) => {
                    const st = states[t.id];
                    const seated = bookings.find((b) => b.tableId === t.id && b.status === "SEATED");
                    const next = bookings.find((b) => b.tableId === t.id && (b.status === "CHECKED_IN" || b.status === "CONFIRMED"));
                    const formId = `t-${t.id}`;
                    return (
                      <tr key={t.id} style={!t.active ? { background: "var(--surface-2)" } : undefined}>
                        <td>
                          <input form={formId} type="text" name="label" defaultValue={t.label} maxLength={20} required aria-label={`Label for ${t.label}`} style={{ width: 76, minHeight: 34 }} />
                        </td>
                        <td>
                          <input form={formId} name="capacity" type="number" min={1} max={20} defaultValue={t.capacity} required aria-label={`Seats at ${t.label}`} style={{ width: 68, minHeight: 34 }} />
                        </td>
                        <td>
                          <input form={formId} type="text" name="zone" defaultValue={t.zone} maxLength={30} list="zone-list" aria-label={`Area of ${t.label}`} style={{ width: 120, minHeight: 34 }} />
                        </td>
                        <td>
                          <span className={`badge ${STATE_BADGE[st]}`}>
                            <span className="status-dot" aria-hidden />
                            {STATE_LABEL[st]}
                          </span>
                        </td>
                        <td className="pt-nowrap">
                          {seated ? (
                            <small style={{ color: "var(--ink-2)" }}>
                              Seated: <strong>{seated.customer.name}</strong> ({seated.partySize})
                            </small>
                          ) : next ? (
                            <Link href={`/partner/reservations?date=${toDateInput(next.startAt)}&open=${next.id}`} style={{ fontSize: "0.82rem", textDecoration: "none" }}>
                              <strong className="pt-num">{fmtTime(next.startAt)}</strong> · {next.customer.name} ({next.partySize}){next.status === "CHECKED_IN" ? " · arrived" : ""}
                            </Link>
                          ) : (
                            <small>None</small>
                          )}
                        </td>
                        <td>
                          <div className="pt-actions">
                            <form id={formId} action={updateTableAction}>
                              <input type="hidden" name="tableId" value={t.id} />
                              <ConfirmSubmit className="btn btn-ghost btn-sm" pendingLabel="Saving…">
                                Save
                              </ConfirmSubmit>
                            </form>
                            <form action={toggleTableAction}>
                              <input type="hidden" name="tableId" value={t.id} />
                              <ConfirmSubmit
                                className={`btn btn-sm ${t.active ? "btn-ghost" : ""}`}
                                title={t.active ? `Take ${t.label} out of service?` : undefined}
                                confirm={t.active ? "No new bookings will be taken on this table. Tables with upcoming bookings cannot be taken out until those guests are moved." : undefined}
                                confirmLabel="Take out of service"
                              >
                                {t.active ? "Take out" : "Put back"}
                              </ConfirmSubmit>
                            </form>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <datalist id="zone-list">
                {zones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </div>
          )}
      </Card>
    </>
  );
}
