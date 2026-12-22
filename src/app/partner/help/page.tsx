import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { SEAT_EARLY_MIN } from "@/lib/logic/seating";
import { STAFF_ESTIMATE_FRESH_MIN } from "@/lib/services/queue";
import { Icon } from "@/components/Icon";
import { Card, PtHead } from "@/components/partner/ui";

export const metadata = { title: "Help & support · Partner" };

export default async function PartnerHelpPage() {
  const { restaurant: r } = await requirePartner();
  const [tables, dishes, confirmed] = await Promise.all([
    prisma.restaurantTable.count({ where: { restaurantId: r.id, active: true } }),
    prisma.menuItem.count({ where: { restaurantId: r.id } }),
    prisma.menuItem.count({ where: { restaurantId: r.id, ingredientsKnown: true } }),
  ]);
  const steps = [
    { done: r.status === "APPROVED", label: r.status === "APPROVED" ? "Listing approved by SmartDine" : `Listing ${r.status === "DRAFT" ? "is a draft: finish your application" : `${r.status.toLowerCase()}: see your verification status`}`, href: "/partner/verification" as string | null, cta: "Verification" },
    { done: tables > 0, label: tables ? `${tables} table${tables === 1 ? "" : "s"} in service` : "Add your tables so diners can book", href: "/partner/tables", cta: "Floor & Tables" },
    { done: dishes > 0, label: dishes ? `${dishes} dishes on the menu` : "Add dishes so diners can pre-order", href: "/partner/menu", cta: "Menu" },
    { done: dishes > 0 && confirmed === dishes, label: dishes ? `${confirmed} of ${dishes} dishes have confirmed allergen data` : "Confirm ingredient and allergen data", href: "/partner/menu?status=allergen", cta: "Review" },
    { done: !!r.imageUrl, label: r.imageUrl ? "Cover photo set" : "Add a cover photo to your listing", href: "/partner/settings#profile", cta: "Settings" },
  ];
  const done = steps.filter((s) => s.done).length;

  const faqs: [string, React.ReactNode][] = [
    [
      "When can I seat a guest or mark a no-show?",
      <>
        Guests can be checked in from {SEAT_EARLY_MIN} minutes before their booking until it ends. A no-show can be recorded once the booked time has passed; pre-orders the kitchen has not started are cancelled automatically.
      </>,
    ],
    [
      "What happens when I cancel a reservation?",
      <>The guest is notified and the released table is offered to the next compatible guest in the walk-in queue. They have the offer window set in Settings to accept.</>,
    ],
    [
      "How is the walk-in wait shown to diners?",
      <>
        The wait you enter on the Overview or Walk-in Queue page is shown with its age, and hidden after {STAFF_ESTIMATE_FRESH_MIN / 60} hours so diners never see a stale number.
      </>,
    ],
    [
      "Where do forecasts and insights come from?",
      <>
        From your own SmartDine history: averages for the same weekday and hour, and simple rules (for example, free tables in the next two hours). Each is labelled &ldquo;Historical average&rdquo;, &ldquo;Rule-based&rdquo; or &ldquo;Live data&rdquo;. They are not AI predictions.
      </>,
    ],
    [
      "Why is revenue lower than my till?",
      <>SmartDine only sees pre-orders placed through the platform. Walk-in and at-table spending in your own POS is not included.</>,
    ],
    [
      "Why do some dishes show “allergen data missing”?",
      <>Allergen flags rely on the ingredient list you confirm. Until you tick &ldquo;this list is complete&rdquo;, diners with allergies are warned and Autopilot skips the dish for them.</>,
    ],
    [
      "How do I close for an evening?",
      <>
        Pause online bookings in <Link href="/partner/settings#availability">Settings</Link> with an optional message. Existing reservations and the queue stay as they are.
      </>,
    ],
    [
      "When does a surplus deal end?",
      <>At the end of its pickup window, or earlier if it sells out or you withdraw it. Portions already claimed stay valid for pickup.</>,
    ],
  ];

  return (
    <>
      <PtHead title="Help & support" description="Setup checklist, how SmartDine handles bookings, and answers to common questions" />

      <div className="pt-split">
        <Card title="Frequently asked questions" flush>
          <div className="pt-faq">
            {faqs.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </Card>

        <div className="pt-stack">
          <Card title="Setup checklist" description={`${done} of ${steps.length} complete`} flush>
            <ul className="pt-check-list">
              {steps.map((s) => (
                <li key={s.label} className={s.done ? "done" : ""}>
                  <span className="tick" aria-hidden>
                    <Icon name="check" />
                  </span>
                  <span className="grow">
                    {s.label}
                    <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
                  </span>
                  {!s.done && s.href ? <Link href={s.href}>{s.cta} →</Link> : null}
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Shortcuts">
            <ul className="pt-legend" style={{ marginTop: 0 }}>
              <li>
                Close a drawer or menu <b><span className="pt-kbd">Esc</span></b>
              </li>
              <li>
                Move a table on the floor plan <b><span className="pt-kbd">←</span> <span className="pt-kbd">→</span> <span className="pt-kbd">↑</span> <span className="pt-kbd">↓</span></b>
              </li>
              <li>
                Search guests <b>top bar</b>
              </li>
            </ul>
          </Card>

          <Card title="Need a hand?">
            <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--ink-2)" }}>
              Listing approvals and diner reports are handled by the SmartDine admin team. Account notices and their decisions arrive in your{" "}
              <Link href="/notifications">notifications</Link>.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
