import type { Restaurant } from "@prisma/client";
import { SubmitButton } from "@/components/SubmitButton";

/** Shared partner form for onboarding and profile settings. */
export function RestaurantForm({
  action,
  restaurant,
  submitLabel,
}: {
  action: (fd: FormData) => Promise<void>;
  restaurant?: Restaurant;
  submitLabel: string;
}) {
  const r = restaurant;
  return (
    <form action={action} className="card">
      <div className="form-grid cols-3">
        <div className="field full">
          <label htmlFor="name">Restaurant name</label>
          <input id="name" name="name" type="text" required defaultValue={r?.name} />
        </div>
        <div className="field full">
          <label htmlFor="description">Description</label>
          <textarea id="description" name="description" maxLength={500} defaultValue={r?.description} />
        </div>
        {r ? (
          <div className="field full">
            <label htmlFor="imageUrl">Cover photo URL</label>
            <input id="imageUrl" name="imageUrl" type="text" maxLength={500} defaultValue={r.imageUrl} placeholder="https://… or /images/…" />
            <p className="hint">An https image link or a file in /images. Leave empty to show your initial instead.</p>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="cuisines">Cuisines</label>
          <input id="cuisines" name="cuisines" type="text" required defaultValue={r?.cuisines} placeholder="Kerala, Seafood" />
          <p className="hint">Comma separated.</p>
        </div>
        <div className="field">
          <label htmlFor="area">Area</label>
          <input id="area" name="area" type="text" required defaultValue={r?.area} placeholder="Kakkanad" />
        </div>
        <div className="field">
          <label htmlFor="address">Address</label>
          <input id="address" name="address" type="text" required defaultValue={r?.address} />
        </div>
        <div className="field">
          <label htmlFor="priceLevel">Price level (1-4)</label>
          <input id="priceLevel" name="priceLevel" type="number" min={1} max={4} required defaultValue={r?.priceLevel ?? 2} />
        </div>
        <div className="field">
          <label htmlFor="avgCostPerPerson">Average cost / person (₹)</label>
          <input id="avgCostPerPerson" name="avgCostPerPerson" type="number" min={50} required defaultValue={r?.avgCostPerPerson ?? 400} />
        </div>
        <div className="field">
          <label htmlFor="diningMinutes">Typical table time (min)</label>
          <input id="diningMinutes" name="diningMinutes" type="number" min={30} max={240} required defaultValue={r?.diningMinutes ?? 90} />
        </div>
        <div className="field">
          <label htmlFor="openTime">Opens</label>
          <input id="openTime" name="openTime" type="time" required defaultValue={r?.openTime ?? "11:00"} />
        </div>
        <div className="field">
          <label htmlFor="closeTime">Closes</label>
          <input id="closeTime" name="closeTime" type="time" required defaultValue={r?.closeTime ?? "23:00"} />
        </div>
        <div className="field">
          <label htmlFor="slotMinutes">Booking slot interval</label>
          <select id="slotMinutes" name="slotMinutes" defaultValue={String(r?.slotMinutes ?? 30)}>
            <option value="15">15 min</option>
            <option value="30">30 min</option>
            <option value="60">60 min</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="taxRate">Tax (%)</label>
          <input id="taxRate" name="taxRate" type="number" min={0} max={30} step={0.5} required defaultValue={r ? r.taxRate * 100 : 5} />
        </div>
        <div className="field">
          <label htmlFor="serviceRate">Service charge (%)</label>
          <input id="serviceRate" name="serviceRate" type="number" min={0} max={20} step={0.5} required defaultValue={r ? r.serviceRate * 100 : 0} />
        </div>
        <div className="field">
          <label htmlFor="cancelCutoffMin">Cancellation cutoff (min before)</label>
          <input id="cancelCutoffMin" name="cancelCutoffMin" type="number" min={0} max={1440} required defaultValue={r?.cancelCutoffMin ?? 60} />
        </div>
        <div className="field">
          <label htmlFor="offerWindowMin">Waitlist offer window (min)</label>
          <input id="offerWindowMin" name="offerWindowMin" type="number" min={2} max={60} required defaultValue={r?.offerWindowMin ?? 10} />
          <p className="hint">How long a waiting customer has to accept a released table.</p>
        </div>
      </div>
      <SubmitButton className="btn btn-gold">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
