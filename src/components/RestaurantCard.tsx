import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { Restaurant } from "@prisma/client";
import { inr, priceLevel } from "@/lib/format";
import { Icon } from "./Icon";
import { Cover, ProBadge, RatingPill, VerifiedBadge } from "./ui";
import { FavoriteButton } from "./FavoriteButton";

export function RestaurantCard({
  r,
  favorite,
  showFavorite = true,
  openSlots,
  party = 2,
  reasons,
  match,
  compare,
  nextSlot,
  eager,
  query,
  featured,
}: {
  r: Restaurant;
  favorite?: boolean;
  showFavorite?: boolean;
  openSlots?: number | null;
  party?: number;
  reasons?: string[];
  match?: number;
  compare?: boolean;
  nextSlot?: string | null;
  eager?: boolean;
  /** Extra search params (e.g. date, time) carried to the restaurant page so the diner's choice is kept. */
  query?: Record<string, string>;
  /** Placed at the top because the restaurant pays for Pro: always labelled. */
  featured?: boolean;
}) {
  const extra = new URLSearchParams(Object.entries(query ?? {}).filter(([, v]) => v)).toString();
  const href = `/restaurants/${r.id}?party=${party}${extra ? `&${extra}` : ""}`;
  const paused = !r.acceptingBookings;
  return (
    <article className="rcard">
      <div className="media">
        <Cover src={r.imageUrl} alt={`${r.name} - ${r.cuisines}`} name={r.name} eager={eager} />
        <div className="top">
          <div className="row-tight">
            <RatingPill rating={r.rating} count={r.ratingCount} />
            {featured ? <span className="badge badge-solid" title="Paid placement for SmartDine Pro restaurants">Featured</span> : null}
            {match != null ? (
              <span className="badge badge-solid" title="Personal match score from your history, menu fit, ratings and availability">
                {match}% match
              </span>
            ) : null}
          </div>
          {showFavorite ? <FavoriteButton restaurantId={r.id} name={r.name} initial={Boolean(favorite)} /> : null}
        </div>
      </div>
      <div className="body">
        <h3>
          <Link href={href}>{r.name}</Link>
        </h3>
        <div className="row-tight card-badges">
          <VerifiedBadge r={r} />
          <ProBadge r={r} />
        </div>
        <div className="r-meta">
          <span>{r.cuisines}</span>
        </div>
        <div className="r-meta">
          <span className="row-tight">
            <Icon name="pin" width={14} height={14} /> {r.area}
          </span>
          <span className="sep" />
          <span>{priceLevel(r.priceLevel)}</span>
          {r.ratingCount ? (
            <>
              <span className="sep" />
              <span>
                {r.ratingCount} review{r.ratingCount === 1 ? "" : "s"}
              </span>
            </>
          ) : null}
        </div>
        {reasons && reasons.length > 0 ? (
          <ul style={{ margin: "2px 0 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 3 }}>
            {reasons.slice(0, 3).map((x) => (
              <li key={x} style={{ fontSize: "0.83rem", color: "var(--ink-2)", display: "flex", gap: 6, alignItems: "center" }}>
                <Icon name="check" width={14} height={14} style={{ color: "var(--green)", flex: "none" }} /> {x}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="foot">
          <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
            <span className="r-cost">
              <strong>~{inr(r.avgCostPerPerson * 2)}</strong> for two
            </span>
            {paused ? (
              <span className="r-avail is-full">Bookings paused</span>
            ) : nextSlot ? (
              <span className="r-avail">
                <span className="status-dot" /> Next table {nextSlot}
              </span>
            ) : openSlots != null ? (
              <span className={`r-avail${openSlots > 0 ? "" : " is-full"}`}>
                <span className="status-dot" /> {openSlots > 0 ? `${openSlots} ${openSlots === 1 ? "slot" : "slots"} free today` : "Fully booked today"}
              </span>
            ) : null}
          </div>
          <div className="r-actions">
            {compare ? (
              <label className="chip-check" title="Add to comparison" style={{ padding: "3px 10px", fontSize: "0.8rem" }}>
                <input type="checkbox" name="ids" value={r.id} /> Compare
              </label>
            ) : null}
            {paused ? null : (
              <ButtonLink href={`${href}#book`} className="btn btn-sm" aria-label={`Reserve a table at ${r.name}`}>
                Reserve table
              </ButtonLink>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
