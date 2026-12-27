import { ButtonLink } from "@/components/ButtonLink";
import { requirePartner } from "@/lib/auth";
import { fmtHM, sp } from "@/lib/format";
import { setAcceptingBookingsAction, updateLocationAction, updateRestaurantAction } from "@/app/actions/partner";
import { changePasswordAction } from "@/app/actions/auth";
import { Icon } from "@/components/Icon";
import { PasswordField } from "@/components/PasswordField";
import { Alert, Cover, Flash, StatusBadge } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { MapPicker } from "@/components/verification/MapPicker";
import { Card, PtHead } from "@/components/partner/ui";

export const metadata = { title: "Settings · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const NAV = [
  ["availability", "Online bookings"],
  ["profile", "Restaurant profile"],
  ["location", "Map location"],
  ["hours", "Opening hours"],
  ["policies", "Reservation policies"],
  ["billing", "Tax & service"],
  ["tables", "Table configuration"],
  ["notifications", "Notifications"],
  ["security", "Account & security"],
] as const;

function Section({ id, title, text, children }: { id: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="pt-form-section" id={id}>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
      <div className="form-grid">{children}</div>
    </div>
  );
}

export default async function PartnerSettingsPage({ searchParams }: Props) {
  const params = await searchParams;
  const { user, restaurant: r } = await requirePartner();
  return (
    <>
      <PtHead
        title="Settings"
        description={
          <>
            Listing status: <StatusBadge status={r.status} />
            {r.statusNote ? ` · ${r.statusNote}` : ""}
          </>
        }
        actions={
          r.status === "APPROVED" ? (
            <ButtonLink href={`/restaurants/${r.id}`} className="btn btn-ghost">
              <Icon name="external" /> View public page
            </ButtonLink>
          ) : null
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="pt-settings">
        <nav className="pt-settings-nav" aria-label="Settings sections">
          {NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </nav>

        <div className="pt-stack">
          <Card
            id="availability"
            title="Online bookings"
            description="Pause new online bookings without being delisted. Existing reservations and the queue are unaffected."
            action={r.acceptingBookings ? <span className="badge badge-green">Accepting bookings</span> : <span className="badge badge-amber">Paused</span>}
          >
            {r.acceptingBookings ? (
              <form action={setAcceptingBookingsAction} className="pt-toolbar" style={{ alignItems: "flex-end" }}>
                <input type="hidden" name="accepting" value="0" />
                <div className="grow" style={{ minWidth: 240 }}>
                  <label htmlFor="pauseNote">Message for diners (optional)</label>
                  <input id="pauseNote" name="pauseNote" maxLength={160} placeholder="Closed for a private event today" />
                </div>
                <ConfirmSubmit className="btn btn-ghost" title="Pause online bookings?" confirm="Diners will not be able to book online until you resume. Existing reservations are kept." confirmLabel="Pause bookings">
                  <Icon name="pause" /> Pause bookings
                </ConfirmSubmit>
              </form>
            ) : (
              <div className="stack-sm">
                <Alert tone="warn">Diners cannot book online right now{r.pauseNote ? `. They see: “${r.pauseNote}”` : "."}</Alert>
                <form action={setAcceptingBookingsAction}>
                  <input type="hidden" name="accepting" value="1" />
                  <ConfirmSubmit className="btn">
                    <Icon name="play" /> Resume bookings
                  </ConfirmSubmit>
                </form>
              </div>
            )}
          </Card>

          <Card
            id="location"
            title="Map location"
            description="Your pin on the Explore map, and where directions take diners"
            action={r.latitude !== null ? <span className="badge badge-green">Exact pin set</span> : <span className="badge badge-amber">No exact pin</span>}
          >
            <form action={updateLocationAction} className="stack-sm">
              {r.latitude === null ? <Alert tone="info">Until you place a pin, diners only see the area, {r.area}, marked as approximate.</Alert> : null}
              <MapPicker key={`${r.latitude},${r.longitude}`} latitude={r.latitude} longitude={r.longitude} />
              <div className="row" style={{ justifyContent: "flex-end" }}>
                {r.latitude !== null && r.status === "APPROVED" ? (
                  <ButtonLink href={`/map?r=${r.id}`} className="btn btn-ghost">
                    View on the map
                  </ButtonLink>
                ) : null}
                <ConfirmSubmit className="btn" pendingLabel="Saving…">
                  Save location
                </ConfirmSubmit>
              </div>
            </form>
          </Card>

          <Card title="Restaurant details" description="What diners see on your listing, and the rules SmartDine uses to take bookings">
            <form action={updateRestaurantAction}>
              <Section id="profile" title="Restaurant profile" text="Name, description, cuisine and location on your public page.">
                <div className="field full">
                  <label htmlFor="name">Restaurant name</label>
                  <input id="name" name="name" type="text" required minLength={2} maxLength={80} defaultValue={r.name} />
                </div>
                <div className="field full">
                  <label htmlFor="description">Description</label>
                  <textarea id="description" name="description" maxLength={500} rows={3} defaultValue={r.description} />
                </div>
                <div className="field">
                  <label htmlFor="cuisines">Cuisines</label>
                  <input id="cuisines" name="cuisines" type="text" required minLength={2} maxLength={120} defaultValue={r.cuisines} placeholder="Kerala, Seafood" />
                  <p className="hint">Comma separated.</p>
                </div>
                <div className="field">
                  <label htmlFor="area">Area</label>
                  <input id="area" name="area" type="text" required minLength={2} maxLength={60} defaultValue={r.area} />
                </div>
                <div className="field full">
                  <label htmlFor="address">Address</label>
                  <input id="address" name="address" type="text" required minLength={5} maxLength={200} defaultValue={r.address} />
                </div>
                <div className="field">
                  <label htmlFor="priceLevel">Price level (1–4)</label>
                  <input id="priceLevel" name="priceLevel" type="number" min={1} max={4} required defaultValue={r.priceLevel} />
                </div>
                <div className="field">
                  <label htmlFor="avgCostPerPerson">Average cost per person (₹)</label>
                  <input id="avgCostPerPerson" name="avgCostPerPerson" type="number" min={50} max={20000} required defaultValue={r.avgCostPerPerson} />
                </div>
                <div className="field full">
                  <label htmlFor="imageUrl">Cover photo URL</label>
                  <input id="imageUrl" name="imageUrl" type="text" maxLength={500} defaultValue={r.imageUrl} placeholder="https://… or /images/…" />
                  <p className="hint">An https image link or a file in /images. Leave empty to show your initial instead.</p>
                </div>
                <div className="field full">
                  <div style={{ aspectRatio: "16 / 7", borderRadius: 10, overflow: "hidden", position: "relative", background: "var(--bg-deep)", maxWidth: 420 }}>
                    <Cover src={r.imageUrl} alt={`${r.name} cover photo`} name={r.name} />
                  </div>
                </div>
              </Section>

              <Section id="hours" title="Opening hours" text="Booking slots are offered between these times. Hours may run past midnight.">
                <div className="field">
                  <label htmlFor="openTime">Opens</label>
                  <input id="openTime" name="openTime" type="time" required defaultValue={r.openTime} />
                </div>
                <div className="field">
                  <label htmlFor="closeTime">Closes</label>
                  <input id="closeTime" name="closeTime" type="time" required defaultValue={r.closeTime} />
                </div>
                <div className="field">
                  <label htmlFor="slotMinutes">Booking slot interval</label>
                  <select id="slotMinutes" name="slotMinutes" defaultValue={String(r.slotMinutes)}>
                    <option value="15">Every 15 min</option>
                    <option value="30">Every 30 min</option>
                    <option value="60">Every hour</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="diningMinutes">Typical table time (min)</label>
                  <input id="diningMinutes" name="diningMinutes" type="number" min={30} max={240} required defaultValue={r.diningMinutes} />
                  <p className="hint">How long a booking holds the table.</p>
                </div>
              </Section>

              <Section id="policies" title="Reservation policies" text="Cancellation cutoff for diners and how long a waiting guest has to accept a released table.">
                <div className="field">
                  <label htmlFor="cancelCutoffMin">Cancellation cutoff (min before)</label>
                  <input id="cancelCutoffMin" name="cancelCutoffMin" type="number" min={0} max={1440} required defaultValue={r.cancelCutoffMin} />
                  <p className="hint">Diners can cancel or modify until this many minutes before the booking.</p>
                </div>
                <div className="field">
                  <label htmlFor="offerWindowMin">Waitlist offer window (min)</label>
                  <input id="offerWindowMin" name="offerWindowMin" type="number" min={2} max={60} required defaultValue={r.offerWindowMin} />
                  <p className="hint">Time a queued guest has to accept a released table.</p>
                </div>
              </Section>

              <Section id="billing" title="Tax & service" text="Applied to pre-order bills, and the deposit diners pay online after booking.">
                <div className="field">
                  <label htmlFor="taxRate">Tax (%)</label>
                  <input id="taxRate" name="taxRate" type="number" min={0} max={30} step={0.5} required defaultValue={r.taxRate * 100} />
                </div>
                <div className="field">
                  <label htmlFor="serviceRate">Service charge (%)</label>
                  <input id="serviceRate" name="serviceRate" type="number" min={0} max={20} step={0.5} required defaultValue={r.serviceRate * 100} />
                </div>
                <div className="field">
                  <label htmlFor="depositPerGuest">Deposit per guest (₹)</label>
                  <input id="depositPerGuest" name="depositPerGuest" type="number" min={0} max={5000} step={50} required defaultValue={r.depositPerGuest} />
                  <p className="hint">Paid online after booking and deducted from the bill. Refunded on cancellation, kept for a no-show. 0 turns it off. Changes apply to new bookings only.</p>
                </div>
              </Section>

              <div className="row" style={{ borderTop: "1px solid var(--line)", paddingTop: 16, justifyContent: "flex-end" }}>
                <small className="grow">
                  Currently open {fmtHM(r.openTime)}–{fmtHM(r.closeTime)}, {r.diningMinutes}-minute tables.
                </small>
                <ConfirmSubmit className="btn" pendingLabel="Saving…">
                  Save changes
                </ConfirmSubmit>
              </div>
            </form>
          </Card>

          <Card id="tables" title="Table configuration" description="Tables, seats and the floor plan diners choose from">
            <ButtonLink href="/partner/tables" className="btn btn-ghost">
              <Icon name="table" /> Open Floor &amp; Tables
            </ButtonLink>
          </Card>

          <Card id="notifications" title="Notifications" description="Choose which SmartDine notifications you receive">
            <ButtonLink href="/notifications?tab=settings" className="btn btn-ghost">
              <Icon name="bell" /> Notification preferences
            </ButtonLink>
          </Card>

          <Card id="security" title="Account & security" description={`Signed in as ${user.email}.`}>
            <form action={changePasswordAction} className="stack-sm" style={{ maxWidth: 420 }}>
              <input type="hidden" name="back" value="/partner/settings" />
              <input type="text" name="username" autoComplete="username" defaultValue={user.email} hidden readOnly />
              <PasswordField id="current" name="current" label="Current password" autoComplete="current-password" />
              <PasswordField id="password" name="password" label="New password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." minLength={8} />
              <PasswordField id="confirm" name="confirm" label="Repeat new password" autoComplete="new-password" minLength={8} />
              <div>
                <ConfirmSubmit className="btn" pendingLabel="Updating…">
                  Update password
                </ConfirmSubmit>
              </div>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
