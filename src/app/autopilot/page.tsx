import Link from "next/link";
import { Suspense } from "react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { DIET_LABELS, SPICE_LABELS, fmtDateTime, fmtTime, inr, sp, timeAgo } from "@/lib/format";
import { ALLERGENS, ALLERGEN_LABELS, type DietType, type DinerPrefs } from "@/lib/logic/allergens";
import { WEIGHTS, type Factor, type Plan } from "@/lib/logic/autopilot";
import { KNOWN_CUISINES } from "@/lib/logic/prefsParse";
import { combineDateTime, toDateInput, toTimeInput } from "@/lib/logic/time";
import { prefsOf } from "@/lib/services/menu";
import { interpretFreeText, runAutopilot, summarizePlans, type PlanSummary } from "@/lib/services/autopilot";
import type { AutopilotInput, AutopilotResult } from "@/lib/logic/autopilot";
import { reserveAction } from "@/app/actions/customer";
import { Alert, AllergyCaveat, Empty, Flash, PageHeader } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { aiEnabled } from "@/lib/ai";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Autopilot" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const FACTOR_LABELS: Record<Factor, string> = {
  budget: "Budget",
  availability: "Table and time",
  wait: "Wait",
  preference: "Food",
  rating: "Rating",
};

const ASK_EXAMPLE = "Veg lunch for 4 tomorrow at 1 pm, under ₹1,500, no peanuts";

export default async function AutopilotPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();
  const arr = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v : v ? [v] : []).map((s) => s.trim().toLowerCase()).filter(Boolean);
  };
  const num = (k: string) => {
    const v = Number(sp(params, k));
    return Number.isFinite(v) && v > 0 ? Math.round(v) : undefined;
  };

  const profile = prefsOf(user);
  const fullForm = sp(params, "form") === "1";
  const now = new Date();

  let budget = num("budget") ?? 2000;
  let guests = num("guests") ?? 2;
  let minutes = num("minutes") ?? 90;
  let date = sp(params, "date") ?? toDateInput(now);
  let time = sp(params, "time") ?? `${String(Math.min(21, Math.max(12, now.getHours() + 1))).padStart(2, "0")}:00`;
  let area = sp(params, "area") ?? "";
  let cuisines = arr("cuisines");
  let prefs: DinerPrefs = fullForm
    ? {
        dietType: (["ANY", "VEGETARIAN", "VEGAN"].includes(sp(params, "diet") ?? "") ? sp(params, "diet") : "ANY") as DietType,
        spiceMax: Math.max(0, Math.min(4, Number(sp(params, "spice") ?? "4"))),
        allergies: arr("allergies").filter((a) => (ALLERGENS as readonly string[]).includes(a)),
        otherAllergies: (sp(params, "otherAllergies") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
        dislikes: (sp(params, "dislikes") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
      }
    : profile;

  const areas = await prisma.restaurant.findMany({ where: { status: "APPROVED" }, select: { area: true }, distinct: ["area"] });
  const text = sp(params, "text")?.trim() ?? "";
  const interpretation = text ? await interpretFreeText(text, user?.id ?? null, areas.map((a) => a.area)) : null;
  if (interpretation) {
    const w = interpretation.when;
    if (w.area) area = w.area;
    if (w.dayOffset != null) date = toDateInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() + w.dayOffset));
    if (w.time) time = w.time;
    const p = interpretation.parsed;
    budget = p.budget ?? budget;
    guests = p.guests ?? guests;
    minutes = p.minutes ?? minutes;
    cuisines = [...new Set([...cuisines, ...p.cuisines])];
    prefs = {
      dietType: p.dietType ?? prefs.dietType,
      spiceMax: p.spiceMax ?? prefs.spiceMax,
      allergies: [...new Set([...prefs.allergies, ...p.allergies])],
      otherAllergies: [...new Set([...(prefs.otherAllergies ?? []), ...p.otherAllergies])],
      dislikes: [...new Set([...prefs.dislikes, ...p.dislikes])],
    };
  }

  const run = sp(params, "run") === "1";
  const startAt = combineDateTime(date, time);
  const errors: string[] = [];
  if (run) {
    if (budget < 100) errors.push("Budget must be at least ₹100.");
    if (guests < 1 || guests > 20) errors.push("Guests must be between 1 and 20.");
    if (minutes < 15 || minutes > 300) errors.push("Time available must be 15-300 minutes.");
    if (!startAt) errors.push("Choose a valid date and time.");
    else if (startAt < new Date(now.getTime() - 5 * 60_000)) errors.push("Choose a time in the future.");
  }
  const input: AutopilotInput | null =
    run && errors.length === 0 && startAt ? { budget, guests, minutes, startAt, area: area || undefined, cuisines, prefs } : null;
  const result = input ? await runAutopilot(input) : null;

  const aiOn = aiEnabled();
  const understood = interpretation
    ? [
        ...interpretation.parsed.notes,
        ...(interpretation.when.area ? [`Area: ${interpretation.when.area}`] : []),
        ...(interpretation.when.dayOffset != null || interpretation.when.time ? [`When: ${fmtDateTime(combineDateTime(date, time) ?? now)}`] : []),
      ]
    : [];
  const [top, ...rest] = result?.plans ?? [];
  // Shown on the closed "Food and allergies" row, so applied filters are never hidden.
  const prefsParts = [
    prefs.dietType !== "ANY" ? DIET_LABELS[prefs.dietType] : null,
    prefs.allergies.length || prefs.otherAllergies?.length
      ? `No ${[...prefs.allergies.map((a) => ALLERGEN_LABELS[a as keyof typeof ALLERGEN_LABELS].toLowerCase()), ...(prefs.otherAllergies ?? [])].join(", ")}`
      : null,
    cuisines.length ? `${cuisines.length} cuisine${cuisines.length === 1 ? "" : "s"}` : null,
    prefs.dislikes.length ? `${prefs.dislikes.length} left out` : null,
  ].filter(Boolean);
  const prefsSummary = prefsParts.length ? prefsParts.join(" · ") : "No restrictions";
  const otherAllergies = prefs.otherAllergies ?? [];
  const canBook = user?.role === "CUSTOMER";

  return (
    <div className="stack ap">
      <PageHeader
        title="Autopilot"
        subtitle="Describe the meal. Get a table and a pre-order that fit your budget, party and time"
      />
      <Flash error={sp(params, "error")} />

      <form method="get" className="card ap-form">
        <input type="hidden" name="run" value="1" />
        <input type="hidden" name="form" value="1" />

        <div className="ap-ask">
          <label htmlFor="text" className="sr-only">
            Describe your meal
          </label>
          <div className="ap-ask-row">
            <div className="ap-ask-box">
              <input id="text" name="text" type="text" placeholder={ASK_EXAMPLE} />
              {/* Drawn over the native placeholder, which cannot scroll: glides when the example is wider than the field. */}
              <span className="ap-ask-example" aria-hidden>
                <span>{ASK_EXAMPLE}</span>
              </span>
            </div>
            <SubmitButton className="btn btn-gold">
              Generate plan
            </SubmitButton>
          </div>
          <p className="hint">
            {aiOn ? "Gemini fills the fields below from this. Optional" : "Fills the fields below from this. Optional"}
          </p>
        </div>

        <fieldset className="ap-group">
          <legend className="sr-only">Party and time</legend>
          <div className="ap-grid">
            <div className="field">
              <label htmlFor="budget">Budget for the party (₹)</label>
              <input id="budget" name="budget" type="number" min={100} step={50} defaultValue={budget} required />
            </div>
            <div className="field">
              <label htmlFor="guests">Guests</label>
              <input id="guests" name="guests" type="number" min={1} max={20} defaultValue={guests} required />
            </div>
            <div className="field">
              <label htmlFor="minutes">Time available (min)</label>
              <input id="minutes" name="minutes" type="number" min={15} max={300} step={5} defaultValue={minutes} required />
            </div>
            <div className="field">
              <label htmlFor="area">Area</label>
              <select id="area" name="area" defaultValue={area}>
                <option value="">Anywhere</option>
                {areas.map((a) => (
                  <option key={a.area} value={a.area}>
                    {a.area}
                  </option>
                ))}
              </select>
            </div>
            <div className="field ap-when">
              <label htmlFor="date">Date</label>
              <input id="date" name="date" type="date" defaultValue={date} min={toDateInput(now)} required />
            </div>
            <div className="field ap-when">
              <label htmlFor="time">Time</label>
              <input id="time" name="time" type="time" defaultValue={time} required />
            </div>
          </div>
        </fieldset>

        <details className="ap-more">
          <summary>
            <span>Food and allergies</span>
            <span className="ap-meta">{prefsSummary}</span>
            <span className="ap-caret" aria-hidden />
          </summary>
        <fieldset className="ap-group">
          <legend>Food</legend>
          <div className="ap-grid">
            <div className="field">
              <label htmlFor="diet">Diet</label>
              <select id="diet" name="diet" defaultValue={prefs.dietType}>
                <option value="ANY">No restriction</option>
                <option value="VEGETARIAN">Vegetarian</option>
                <option value="VEGAN">Vegan</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="spice">Max spice</label>
              <select id="spice" name="spice" defaultValue={String(prefs.spiceMax)}>
                {SPICE_LABELS.map((l, i) => (
                  <option key={l} value={i}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="field ap-span-2">
              <label htmlFor="dislikes">Leave out</label>
              <input id="dislikes" name="dislikes" type="text" defaultValue={prefs.dislikes.join(", ")} placeholder="Onion, mushroom" />
            </div>
          </div>
          <div className="ap-chips-label">Cuisines</div>
          <div className="chips">
            {KNOWN_CUISINES.map((c) => (
              <label key={c} className="chip-check">
                <input type="checkbox" name="cuisines" value={c} defaultChecked={cuisines.includes(c)} /> {c.charAt(0).toUpperCase() + c.slice(1)}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="ap-group">
          <legend>Allergies</legend>
          <p className="hint ap-legend-hint">Strict: dishes without allergen data are left out</p>
          <div className="chips">
            {ALLERGENS.map((a) => (
              <label key={a} className="chip-check">
                <input type="checkbox" name="allergies" value={a} defaultChecked={prefs.allergies.includes(a)} /> {ALLERGEN_LABELS[a]}
              </label>
            ))}
          </div>
          <div className="field">
            <label htmlFor="otherAllergies">Other allergies</label>
            <input id="otherAllergies" name="otherAllergies" type="text" defaultValue={otherAllergies.join(", ")} placeholder="Mustard, kiwi" />
          </div>
        </fieldset>
        </details>

        <p className="ap-form-note">
          {user ? (
            "Food and allergy defaults come from your saved profile"
          ) : (
            <>
              <Link href="/login">Sign in</Link> to book and use saved preferences
            </>
          )}
        </p>
      </form>

      {interpretation ? (
        <div className="ap-read">
          <div className="ap-read-head">
            <span>Read from your description</span>
            <span className="ap-meta">{interpretation.source === "AI" ? `Gemini · ${interpretation.model}` : "Rule-based"}</span>
          </div>
          {understood.length ? (
            <ul className="ap-tags">
              {understood.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : (
            <p className="ap-muted">Nothing specific, so the form values were used</p>
          )}
          {interpretation.aiError ? <p className="ap-muted">Gemini unavailable, rules used instead: {interpretation.aiError}</p> : null}
        </div>
      ) : null}

      {errors.length > 0 ? <div className="alert alert-error">{errors.join(" ")}</div> : null}

      {result && input ? (
        <section className="stack">
          <div className="ap-results-head">
            <h2>
              {result.plans.length} plan{result.plans.length === 1 ? "" : "s"} for {guests}
            </h2>
            <span className="ap-meta">{startAt ? fmtDateTime(startAt) : ""}</span>
          </div>
          {otherAllergies.length > 0 ? (
            <Alert tone="warn">
              <strong>We cannot fully check for {otherAllergies.join(", ")}.</strong> Restaurants do not label it as an allergen here. Dishes that
              name it, or that have no ingredient list, are left out, but others may still contain it. Confirm with the restaurant before you eat.
            </Alert>
          ) : null}
          {prefs.allergies.length > 0 ? <AllergyCaveat /> : null}

          {!top ? (
            <>
              <Empty title="No restaurant fits every constraint">Try a later time, a larger budget or more time.</Empty>
              <Suspense fallback={<SummaryPending />}>
                <PlanSummaryCard input={input} result={result} text={text} userId={user?.id ?? null} />
              </Suspense>
            </>
          ) : (
            <article className="card ap-top">
              <header className="ap-top-head">
                <div>
                  <h3>
                    <Link href={`/restaurants/${top.restaurantId}`}>{top.name}</Link>
                  </h3>
                  <div className="ap-sub">
                    {top.area}
                    <span className="chit">
                      {top.slot.tableLabel} · {fmtTime(top.slot.startAt)}
                    </span>
                    <span>{top.slot.capacity} seats</span>
                  </div>
                </div>
                <div className="ap-score">
                  <span className="ap-score-num">{top.score}</span>
                  <span className="ap-meta">match score</span>
                </div>
              </header>

              <div className="ap-top-body">
                <div className="ap-top-main">
                  <Suspense fallback={<SummaryPending />}>
                    <PlanSummaryCard input={input} result={result} text={text} userId={user?.id ?? null} />
                  </Suspense>
                  <Reasons p={top} />
                  <Details p={top} />
                </div>
                <MealBill p={top} guests={guests} canBook={canBook} open />
              </div>
            </article>
          )}

          {rest.length > 0 ? (
            <div className="card ap-others">
              <h3 className="ap-others-title">Other plans</h3>
              {rest.map((p, i) => (
                <details key={p.restaurantId} className="ap-row">
                  <summary>
                    <span className="ap-rank">{i + 2}</span>
                    <span className="ap-row-name">
                      <strong>{p.name}</strong>
                      <span className="ap-muted">{p.area}</span>
                    </span>
                    <span className="chit">
                      {p.slot.tableLabel} · {fmtTime(p.slot.startAt)}
                    </span>
                    <span className="ap-row-total">{inr(p.total)}</span>
                    <span className="ap-row-score">{p.score}</span>
                    <span className="ap-caret" aria-hidden />
                  </summary>
                  <div className="ap-row-body">
                    <div className="ap-top-main">
                      <Reasons p={p} />
                      <Details p={p} />
                      <Link className="ap-link" href={`/restaurants/${p.restaurantId}`}>
                        View restaurant
                      </Link>
                    </div>
                    <MealBill p={p} guests={guests} canBook={canBook} />
                  </div>
                </details>
              ))}
            </div>
          ) : null}

          {result.excluded.length > 0 ? (
            <details className="ap-excluded">
              <summary>
                {result.excluded.length} restaurant{result.excluded.length === 1 ? "" : "s"} left out by your constraints
              </summary>
              <ul>
                {result.excluded.map((e) => (
                  <li key={e.restaurantId}>
                    <span>{e.name}</span>
                    <span className="ap-muted">{e.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Reasons({ p }: { p: Plan }) {
  return (
      <ul className="ap-reasons">
        {p.reasons.map((r) => (
          <li key={r}>
            <Icon name="check" />
            {r}
          </li>
        ))}
        {p.warnings.map((w) => (
          <li key={w} className="warn">
            <Icon name="alert" />
            {w}
          </li>
        ))}
      </ul>
  );
}

/** Timing and score breakdown, folded so the plan reads as one answer first. */
function Details({ p }: { p: Plan }) {
  return (
    <details className="ap-why">
      <summary>
        <span>Timing and score</span>
        <span className="ap-caret" aria-hidden />
      </summary>
      <dl className="ap-timing">
        <div>
          <dt>Meal</dt>
          <dd>
            ~{p.estMealMinutes} min <span className="ap-muted">estimate from prep and typical eating time</span>
          </dd>
        </div>
        <div>
          <dt>Table held</dt>
          <dd>{p.restaurantDiningMinutes} min</dd>
        </div>
        <div>
          <dt>Wait</dt>
          <dd>{p.delayMinutes > 0 ? `${p.delayMinutes} min after your requested time` : "None, table free at your time"}</dd>
        </div>
        {p.walkInWait ? (
          <div>
            <dt>Walk-in queue</dt>
            <dd>
              {p.walkInWait.minutes} min <span className="ap-muted">staff estimate, {timeAgo(p.walkInWait.updatedAt)}. Not needed with this booking</span>
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="ap-breakdown">
      {(Object.keys(WEIGHTS) as Factor[]).map((k) => (
        <div key={k} className="ap-bar">
          <span>{FACTOR_LABELS[k]}</span>
          <div className="ap-bar-track" aria-hidden>
            <div className="ap-bar-fill" style={{ width: `${Math.round(p.breakdown[k] * 100)}%` }} />
          </div>
          <span className="ap-num">{Math.round(p.breakdown[k] * 100)}</span>
          <span className="ap-weight">{WEIGHTS[k] * 100}%</span>
        </div>
      ))}
      </div>
    </details>
  );
}

/** The pre-order as a restaurant bill. Customers can edit quantities and book from it. */
function MealBill({ p, guests, canBook, open }: { p: Plan; guests: number; canBook: boolean; open?: boolean }) {
  const lines = (
    <>
      <div className="ap-bill-head">
        <span>Suggested meal</span>
        <span className="ap-meta">
          {guests} guest{guests === 1 ? "" : "s"} · current prices
        </span>
      </div>
      <table className="ap-bill-lines">
        <tbody>
          {p.meal.map((l) => (
            <tr key={l.dish.id}>
              <td className="ap-qty-cell">
                {canBook ? (
                  <input className="qty" type="number" name={`qty_${l.dish.id}`} min={0} max={20} defaultValue={l.quantity} aria-label={`Quantity of ${l.dish.name}`} />
                ) : (
                  <span className="ap-num">{l.quantity}×</span>
                )}
              </td>
              <td>
                {l.dish.name}
                <div className="ap-muted">
                  {DIET_LABELS[l.dish.dietType]} · ~{l.dish.prepMinutes} min prep
                </div>
              </td>
              <td className="ap-num">{inr(l.dish.price * l.quantity)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Subtotal</td>
            <td className="ap-num">{inr(p.subtotal)}</td>
          </tr>
          <tr>
            <td colSpan={2}>Taxes</td>
            <td className="ap-num">{inr(p.tax)}</td>
          </tr>
          {p.service > 0 ? (
            <tr>
              <td colSpan={2}>Service charge</td>
              <td className="ap-num">{inr(p.service)}</td>
            </tr>
          ) : null}
          <tr className="ap-bill-total">
            <td colSpan={2}>Estimated total</td>
            <td className="ap-num">{inr(p.total)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="ap-fine">
        One main per guest. Shared starters and desserts, one per two guests, only within budget and time. Tips and drinks not
        included. The final bill uses prices at the time of ordering.
      </p>
    </>
  );

  if (!canBook) {
    return (
      <div className={`ap-bill${open ? "" : " ap-bill-compact"}`}>
        {lines}
        <p className="ap-fine">
          <Link href="/login">Sign in as a diner</Link> to book this table and send the pre-order
        </p>
      </div>
    );
  }
  return (
    <form action={reserveAction} className={`ap-bill${open ? "" : " ap-bill-compact"}`}>
      <input type="hidden" name="restaurantId" value={p.restaurantId} />
      <input type="hidden" name="date" value={toDateInput(p.slot.startAt)} />
      <input type="hidden" name="time" value={toTimeInput(p.slot.startAt)} />
      <input type="hidden" name="partySize" value={guests} />
      <input type="hidden" name="tableId" value={p.slot.tableId} />
      <input type="hidden" name="source" value="AUTOPILOT" />
      <input type="hidden" name="back" value="/autopilot" />
      {lines}
      <p className="ap-fine">Set a quantity to 0 to drop a dish</p>
      <label className="check">
        <input type="checkbox" name="confirm" required /> Book table {p.slot.tableLabel} at {fmtTime(p.slot.startAt)} and send this
        pre-order to the restaurant
      </label>
      <SubmitButton className="btn btn-gold btn-block">
        Confirm booking and pre-order
      </SubmitButton>
    </form>
  );
}

function SummaryPending() {
  return (
    <div className="ap-summary">
      <div className="ap-summary-head">
        <span>Concierge</span>
      </div>
      <p className="ap-muted">Gemini is reading your plans…</p>
    </div>
  );
}

/** Gemini's comparison of the plans. Streams in after the plans so they are never delayed by the AI. */
async function PlanSummaryCard(props: { input: AutopilotInput; result: AutopilotResult; text: string; userId: string | null }) {
  const summary: PlanSummary = await summarizePlans(props.input, props.result, props.text, props.userId);
  if (!summary.ok) {
    return (
      <div className="ap-summary">
        <div className="ap-summary-head">
          <span>Concierge</span>
          <span className="ap-meta">Unavailable</span>
        </div>
        <p className="ap-muted">{summary.reason} The ranking is unaffected</p>
      </div>
    );
  }
  return (
    <div className="ap-summary">
      <div className="ap-summary-head">
        <span>Concierge</span>
        <span className="ap-meta">Gemini · {summary.model}</span>
      </div>
      <p>{summary.text}</p>
      <p className="ap-fine">Written only from the plan data. The ranking itself is rule-based</p>
    </div>
  );
}
