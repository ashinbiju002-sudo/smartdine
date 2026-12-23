import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { fmtDateTime, fmtTime, inr, sp } from "@/lib/format";
import { toTimeInput } from "@/lib/logic/time";
import { dealIsClaimable } from "@/lib/services/deals";
import { claimPickedUpAction, createDealAction, deactivateDealAction, updateDealAction } from "@/app/actions/partner";
import { DealCountdown } from "@/components/DealCountdown";
import { Icon } from "@/components/Icon";
import { DietMark, Flash, StatusBadge } from "@/components/ui";
import { CloseOnEscape } from "@/components/partner/CloseOnEscape";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { EmptyInline, Kpi, PtHead } from "@/components/partner/ui";

export const metadata = { title: "Surplus deals · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const TABS = { live: "Active", scheduled: "Scheduled", ended: "Ended" } as const;
type Tab = keyof typeof TABS;

export default async function PartnerDealsPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant } = await requirePartner();
  const now = new Date();
  const deals = await prisma.surplusDeal.findMany({
    where: { restaurantId: restaurant.id },
    include: { claims: { include: { customer: { select: { name: true, phone: true } } }, orderBy: { createdAt: "desc" } } },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  const phase = (d: (typeof deals)[number]): Tab => (!dealIsClaimable(d, now) ? "ended" : d.pickupStart > now ? "scheduled" : "live");
  const tab: Tab = (Object.keys(TABS) as Tab[]).includes(sp(params, "tab") as Tab) ? (sp(params, "tab") as Tab) : "live";
  const edit = sp(params, "edit");
  const editing = edit && edit !== "new" ? deals.find((d) => d.id === edit && d.active) : undefined;
  const shown = deals.filter((d) => phase(d) === tab);

  const claims = deals.flatMap((d) => d.claims.filter((c) => c.status !== "CANCELLED").map((c) => ({ ...c, deal: d })));
  const portions = claims.reduce((s, c) => s + c.quantity, 0);
  const revenue = claims.reduce((s, c) => s + c.quantity * c.deal.dealPrice, 0);
  const pickedUp = claims.filter((c) => c.status === "PICKED_UP").reduce((s, c) => s + c.quantity, 0);
  const grams = claims.reduce((s, c) => s + (c.deal.portionGrams ? c.deal.portionGrams * c.quantity : 0), 0);
  const tabLink = (t: Tab) => `/partner/deals${t === "live" ? "" : `?tab=${t}`}`;
  const closeHref = tabLink(tab);

  return (
    <>
      <PtHead
        title="Surplus deals"
        description="Sell surplus food at a discount before it goes to waste. Diners claim portions and pick them up in your window."
        actions={
          restaurant.status === "APPROVED" ? (
            <ButtonLink href={`${tabLink(tab)}${tab === "live" ? "?" : "&"}edit=new`} className="btn" scroll={false}>
              <Icon name="plus" /> New deal
            </ButtonLink>
          ) : (
            <span className="badge badge-amber">Available after admin approval</span>
          )
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="pt-kpis">
        <Kpi label="Active now" value={deals.filter((d) => phase(d) === "live").length} sub={`${deals.filter((d) => phase(d) === "scheduled").length} scheduled`} />
        <Kpi label="Portions claimed" value={portions} sub={portions ? `${Math.round((pickedUp / portions) * 100)}% picked up` : "across your recent deals"} />
        <Kpi label="Deal revenue" value={inr(revenue)} sub="claimed portions × deal price" />
        <Kpi label="Food rescued" value={grams ? (grams >= 1000 ? `${(grams / 1000).toFixed(1)} kg` : `${grams} g`) : "–"} sub={grams ? "from declared portion weights" : "add portion weights to track this"} />
      </div>

      <nav className="tabs" aria-label="Deal status">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link key={t} href={tabLink(t)} aria-current={tab === t ? "page" : undefined}>
            {TABS[t]} <span className="badge">{deals.filter((d) => phase(d) === t).length}</span>
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <div className="pt-card">
          <EmptyInline title={tab === "live" ? "No active deals" : tab === "scheduled" ? "Nothing scheduled" : "No ended deals yet"}>
            {tab !== "ended" && restaurant.status === "APPROVED" ? (
              <Link href={`${tabLink(tab)}${tab === "live" ? "?" : "&"}edit=new`} scroll={false}>
                Publish a deal
              </Link>
            ) : null}
          </EmptyInline>
        </div>
      ) : (
        <div className="pt-deals">
          {shown.map((d) => {
            const p = phase(d);
            const off = Math.round((1 - d.dealPrice / d.originalPrice) * 100);
            const endedLabel = !d.active ? "Withdrawn" : d.claimed >= d.quantity ? "Sold out" : "Expired";
            return (
              <article key={d.id} className="pt-deal">
                <div className="pt-deal-body">
                  <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: "flex", gap: 7, alignItems: "center" }}>
                        {d.dietType ? <DietMark diet={d.dietType} /> : null}
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.title}</span>
                      </strong>
                      <small>Created {fmtDateTime(d.createdAt)}</small>
                    </div>
                    {p === "live" ? (
                      <DealCountdown expiresAt={d.expiresAt.toISOString()} className="pt-deal-timer" />
                    ) : p === "scheduled" ? (
                      <span className="badge badge-blue">Starts {fmtTime(d.pickupStart)}</span>
                    ) : (
                      <span className="badge">{endedLabel}</span>
                    )}
                  </div>
                  {d.description ? <p className="pt-dish-desc">{d.description}</p> : null}
                  <div className="pt-deal-price">
                    <strong>{inr(d.dealPrice)}</strong>
                    <s>{inr(d.originalPrice)}</s>
                    <span className="badge badge-green">{off}% off</span>
                  </div>
                  <div>
                    <div className="row-between" style={{ fontSize: "0.8rem" }}>
                      <span>
                        <strong className="pt-num">{d.claimed}</strong> of {d.quantity} portions claimed
                      </span>
                      <span className="muted pt-num">{d.quantity - d.claimed} left</span>
                    </div>
                    <div className="pt-meter" aria-hidden>
                      <span style={{ width: `${Math.min(100, (d.claimed / d.quantity) * 100)}%` }} />
                    </div>
                  </div>
                  <small>
                    <Icon name="clock" width={13} height={13} style={{ verticalAlign: -2 }} /> Pickup {fmtTime(d.pickupStart)}–{fmtTime(d.pickupEnd)}
                    {d.portionGrams ? ` · ${d.portionGrams} g per portion` : ""}
                  </small>
                </div>
                {d.claims.length ? (
                  <div className="pt-deal-claims">
                    <ul className="pt-list">
                      {d.claims.slice(0, 5).map((c) => (
                        <li key={c.id}>
                          <div className="grow">
                            <strong>
                              {c.quantity}× for {c.customer.name}
                            </strong>
                            {c.customer.phone ? <small>{c.customer.phone}</small> : null}
                          </div>
                          {c.status === "CLAIMED" ? (
                            <form action={claimPickedUpAction}>
                              <input type="hidden" name="claimId" value={c.id} />
                              <ConfirmSubmit className="btn btn-ghost btn-sm" pendingLabel="…">
                                Picked up
                              </ConfirmSubmit>
                            </form>
                          ) : (
                            <StatusBadge status={c.status} />
                          )}
                        </li>
                      ))}
                    </ul>
                    {d.claims.length > 5 ? <div className="pt-card-foot">+{d.claims.length - 5} more claims</div> : null}
                  </div>
                ) : null}
                {p !== "ended" ? (
                  <div className="pt-card-foot">
                    <ButtonLink href={`${tabLink(tab)}${tab === "live" ? "?" : "&"}edit=${d.id}`} className="btn btn-ghost btn-sm" scroll={false}>
                      <Icon name="edit" /> Edit
                    </ButtonLink>
                    <form action={deactivateDealAction}>
                      <input type="hidden" name="dealId" value={d.id} />
                      <ConfirmSubmit
                        className="btn btn-danger btn-sm"
                        title="Withdraw this deal?"
                        confirm={`Diners can no longer claim “${d.title}”. Portions already claimed stay valid for pickup.`}
                        confirmLabel="Withdraw deal"
                        danger
                      >
                        Withdraw
                      </ConfirmSubmit>
                    </form>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {edit ? (
        <>
          <CloseOnEscape href={closeHref} />
          <Link href={closeHref} className="pt-scrim" aria-label="Close" scroll={false} />
          <aside className="pt-drawer" role="dialog" aria-modal="true" aria-labelledby="deal-title">
            <div className="pt-drawer-head">
              <h2 id="deal-title">{editing ? `Edit ${editing.title}` : edit === "new" ? "New surplus deal" : "Deal not editable"}</h2>
              <Link href={closeHref} className="pt-icon-btn" aria-label="Close" scroll={false}>
                <Icon name="x" />
              </Link>
            </div>
            <div className="pt-drawer-body">
              {editing ? (
                <form action={updateDealAction}>
                  <input type="hidden" name="dealId" value={editing.id} />
                  <p className="hint" style={{ marginTop: 0 }}>
                    Original price {inr(editing.originalPrice)} · {editing.claimed} portion{editing.claimed === 1 ? "" : "s"} already claimed.
                  </p>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="e-price">Deal price (₹)</label>
                      <input id="e-price" name="dealPrice" type="number" min={1} max={editing.originalPrice - 1} required defaultValue={editing.dealPrice} />
                    </div>
                    <div className="field">
                      <label htmlFor="e-qty">Portions</label>
                      <input id="e-qty" name="quantity" type="number" min={Math.max(1, editing.claimed)} max={100} required defaultValue={editing.quantity} />
                    </div>
                    <div className="field">
                      <label htmlFor="e-end">Pickup until</label>
                      <input id="e-end" name="pickupEnd" type="time" required defaultValue={toTimeInput(editing.pickupEnd)} />
                    </div>
                    <div className="field full">
                      <label htmlFor="e-desc">Description</label>
                      <textarea id="e-desc" name="description" maxLength={300} rows={3} defaultValue={editing.description} />
                    </div>
                  </div>
                  <ConfirmSubmit className="btn" pendingLabel="Saving…">
                    Save changes
                  </ConfirmSubmit>
                </form>
              ) : edit === "new" ? (
                <form action={createDealAction}>
                  <div className="form-grid">
                    <div className="field full">
                      <label htmlFor="title">Item</label>
                      <input id="title" name="title" type="text" required maxLength={80} placeholder="Veg biryani portion" />
                    </div>
                    <div className="field full">
                      <label htmlFor="description">Description</label>
                      <textarea id="description" name="description" maxLength={300} rows={2} />
                    </div>
                    <div className="field">
                      <label htmlFor="originalPrice">Original price (₹)</label>
                      <input id="originalPrice" name="originalPrice" type="number" min={1} required />
                    </div>
                    <div className="field">
                      <label htmlFor="dealPrice">Deal price (₹)</label>
                      <input id="dealPrice" name="dealPrice" type="number" min={1} required />
                    </div>
                    <div className="field">
                      <label htmlFor="quantity">Portions</label>
                      <input id="quantity" name="quantity" type="number" min={1} max={100} required defaultValue={5} />
                    </div>
                    <div className="field">
                      <label htmlFor="dietType">Diet</label>
                      <select id="dietType" name="dietType" required defaultValue="">
                        <option value="" disabled>
                          Choose…
                        </option>
                        <option value="VEGETARIAN">Vegetarian</option>
                        <option value="VEGAN">Vegan</option>
                        <option value="NON_VEG">Non-vegetarian</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="pickupStart">Pickup from (today)</label>
                      <input id="pickupStart" name="pickupStart" type="time" required />
                    </div>
                    <div className="field">
                      <label htmlFor="pickupEnd">Pickup until</label>
                      <input id="pickupEnd" name="pickupEnd" type="time" required />
                    </div>
                    <div className="field">
                      <label htmlFor="portionGrams">Grams per portion</label>
                      <input id="portionGrams" name="portionGrams" type="number" min={10} max={5000} placeholder="350" />
                    </div>
                    <div className="field">
                      <label htmlFor="imageUrl">Photo URL</label>
                      <input id="imageUrl" name="imageUrl" type="url" maxLength={500} placeholder="Optional, https://…" />
                    </div>
                  </div>
                  <p className="hint" style={{ marginTop: -6 }}>
                    The deal expires when pickup ends. Without a photo, your cover photo is used.
                  </p>
                  <label className="check" style={{ margin: "12px 0 16px" }}>
                    <input type="checkbox" name="safety" required /> I confirm this food was prepared today, stored safely and is eligible for sale.
                  </label>
                  <ConfirmSubmit className="btn" pendingLabel="Publishing…" disabled={restaurant.status !== "APPROVED"}>
                    Publish deal
                  </ConfirmSubmit>
                </form>
              ) : (
                <EmptyInline title="This deal cannot be edited">Withdrawn and other restaurants&rsquo; deals cannot be changed.</EmptyInline>
              )}
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}
