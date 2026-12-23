import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fmtHM, fmtTime, inr, priceLevel, timeAgo } from "@/lib/format";
import { isEligible } from "@/lib/logic/allergens";
import { minutesBetween, toDateInput } from "@/lib/logic/time";
import { daySlots } from "@/lib/services/reservations";
import { hasPrefs, prefsOf, toDish } from "@/lib/services/menu";
import { STAFF_ESTIMATE_FRESH_MIN } from "@/lib/services/queue";
import { Empty, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Compare restaurants" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ComparePage({ searchParams }: Props) {
  const params = await searchParams;
  const raw = params.ids;
  const ids = (Array.isArray(raw) ? raw : raw ? raw.split(",") : []).slice(0, 4);
  const party = Math.max(1, Math.min(20, Number(params.party ?? "2") || 2));
  const user = await getCurrentUser();
  const prefs = prefsOf(user);

  const all = await prisma.restaurant.findMany({ where: { status: "APPROVED" }, orderBy: { name: "asc" } });
  const chosen =
    ids.length >= 2
      ? await prisma.restaurant.findMany({
          where: { id: { in: ids }, status: "APPROVED" },
          include: { tables: true, menuItems: { include: { ingredients: true } } },
        })
      : [];
  const today = toDateInput(new Date());
  const slots = await Promise.all(chosen.map((r) => daySlots(r, today, party)));

  const rows = chosen.map((r, i) => {
    const dishes = r.menuItems.map(toDish).filter((d) => d.available);
    const eligible = dishes.filter((d) => isEligible(d, prefs));
    const mains = dishes.filter((d) => d.course === "MAIN");
    const open = slots[i].filter((o) => o.table);
    const fresh =
      r.walkInWaitMin != null && r.walkInWaitAt != null && minutesBetween(r.walkInWaitAt, new Date()) <= STAFF_ESTIMATE_FRESH_MIN;
    return {
      r,
      fit: dishes.length ? Math.round((eligible.length / dishes.length) * 100) : 0,
      eligible: eligible.length,
      cheapestMain: mains.length ? Math.min(...mains.map((m) => m.price)) : null,
      fastestMain: mains.length ? Math.min(...mains.map((m) => m.prepMinutes)) : null,
      open,
      fresh,
    };
  });

  const best = <T,>(values: (T | null)[], pick: (a: T, b: T) => boolean) => {
    let b: T | null = null;
    for (const v of values) if (v != null && (b == null || pick(v, b))) b = v;
    return b;
  };
  const bestRating = best(rows.map((x) => x.r.rating), (a, b) => a > b);
  const bestCost = best(rows.map((x) => x.r.avgCostPerPerson), (a, b) => a < b);
  const bestFit = best(rows.map((x) => x.fit), (a, b) => a > b);
  const bestSlots = best(rows.map((x) => x.open.length), (a, b) => a > b);
  const mark = (cond: boolean) => (cond ? <span className="badge badge-gold" style={{ marginLeft: 6 }}>best</span> : null);

  return (
    <div className="stack">
      <PageHeader
        title="Compare restaurants"
        subtitle="Side-by-side on price, rating, wait, availability and how well the menu fits your preferences"
      />
      <form method="get" className="card">
        <p style={{ marginTop: 0 }}>Pick 2-4 restaurants:</p>
        <div className="chips" style={{ marginBottom: 12 }}>
          {all.map((r) => (
            <label key={r.id} className="chip-check">
              <input type="checkbox" name="ids" value={r.id} defaultChecked={ids.includes(r.id)} /> {r.name}
            </label>
          ))}
        </div>
        <div className="row">
          <label htmlFor="party" style={{ margin: 0 }}>
            Party size
          </label>
          <input id="party" name="party" type="number" min={1} max={20} defaultValue={party} style={{ width: 90 }} />
          <SubmitButton className="btn">
            Compare
          </SubmitButton>
        </div>
      </form>

      {rows.length < 2 ? (
        <Empty>Select at least two restaurants to compare.</Empty>
      ) : (
        <div className="card table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Factor</th>
                {rows.map((x) => (
                  <th key={x.r.id}>
                    <Link href={`/restaurants/${x.r.id}?party=${party}`}>{x.r.name}</Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Price</td>
                {rows.map((x) => (
                  <td key={x.r.id}>
                    {priceLevel(x.r.priceLevel)} · ~{inr(x.r.avgCostPerPerson)}/person{mark(x.r.avgCostPerPerson === bestCost)}
                    <br />
                    <small>Cheapest main: {x.cheapestMain != null ? inr(x.cheapestMain) : "-"}</small>
                  </td>
                ))}
              </tr>
              <tr>
                <td>Rating</td>
                {rows.map((x) => (
                  <td key={x.r.id}>
                    {x.r.ratingCount ? `★ ${x.r.rating.toFixed(1)} (${x.r.ratingCount})` : "No ratings yet"}
                    {x.r.ratingCount ? mark(x.r.rating === bestRating) : null}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Tables today for {party}</td>
                {rows.map((x) => (
                  <td key={x.r.id}>
                    {x.open.length} open slots{mark(x.open.length === bestSlots && x.open.length > 0)}
                    <br />
                    <small>{x.open[0] ? `Next: ${fmtTime(x.open[0].startAt)}` : "Fully booked today"}</small>
                  </td>
                ))}
              </tr>
              <tr>
                <td>Walk-in wait</td>
                {rows.map((x) => (
                  <td key={x.r.id}>
                    {x.fresh ? (
                      <>
                        <span className="badge badge-amber">estimate</span> {x.r.walkInWaitMin} min
                        <br />
                        <small>staff-entered, {timeAgo(x.r.walkInWaitAt!)}</small>
                      </>
                    ) : (
                      <small>No recent staff update</small>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Fastest main (prep)</td>
                {rows.map((x) => (
                  <td key={x.r.id}>{x.fastestMain != null ? `~${x.fastestMain} min (restaurant estimate)` : "-"}</td>
                ))}
              </tr>
              <tr>
                <td>Menu fit {user && hasPrefs(prefs) ? "for you" : ""}</td>
                {rows.map((x) => (
                  <td key={x.r.id}>
                    {x.fit}% ({x.eligible} dishes){mark(x.fit === bestFit)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Cuisine</td>
                {rows.map((x) => (
                  <td key={x.r.id}>{x.r.cuisines}</td>
                ))}
              </tr>
              <tr>
                <td>Hours</td>
                {rows.map((x) => (
                  <td key={x.r.id}>
                    {fmtHM(x.r.openTime)} - {fmtHM(x.r.closeTime)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Area</td>
                {rows.map((x) => (
                  <td key={x.r.id}>{x.r.area}</td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="hint" style={{ marginTop: 10 }}>
            Availability is computed from SmartDine bookings at page load. Menu fit counts available dishes matching your diet,
            spice and allergy settings; dishes without allergen data are excluded when you have allergies.
            {!user || !hasPrefs(prefs) ? " Set your preferences in your profile for a personal fit score." : ""}
          </p>
        </div>
      )}
    </div>
  );
}
