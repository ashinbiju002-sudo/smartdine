# SmartDine

AI-driven smart restaurant reservation and dining management. This is a **Next.js web MVP** built from
`docs/SmartDine_SRS.md`. It runs entirely on your machine: SQLite database, no cloud accounts, and AI is optional.

> The SRS targets an Android-first app. This project implements it as a mobile-first responsive web app
> (Next.js), as requested. It runs in a phone browser and can later be wrapped as a PWA or Android WebView.

## Quick start (local)

Prerequisite: **Node.js 20 LTS or newer** (`node -v`). On Windows: `winget install OpenJS.NodeJS.LTS`, then open a new terminal.

```powershell
cd C:\smartdine
npm install
npm run setup      # creates prisma/dev.db and loads demo data
npm run dev        # http://localhost:3000
```

Demo accounts (local only, created by the seed):

| Role | Email | Password |
|---|---|---|
| Customer | customer@smartdine.local | Customer@123 |
| Partner (Malabar Spice House) | partner@smartdine.local | Partner@123 |
| Partner (pending approval) | partner2@smartdine.local | Partner@123 |
| Admin | admin@smartdine.local | Admin@123 |

Extra diners for group/queue demos: `anu@`, `rahul@`, `meera@smartdine.local` (password `Customer@123`).
The seed also creates 90 days of booking history (about 1,300 past reservations, pre-orders and reviews) so the
analytics, peak-hour heatmaps and recommendations have data. All of it is fictional demo data.

## What's inside

- **Diners:** search with filters and live availability, an interactive floor plan to pick your table, personalised
  restaurant and dish recommendations (each with its reasons), allergy-aware menus, pre-ordering timed to your arrival,
  booking confirmation with reference, print and calendar file, reservation history, favourites, notification settings.
- **Restaurants:** day-by-day reservations, a drag-and-drop floor plan, menu and pricing (with bulk price changes),
  kitchen timing, customers, analytics (revenue, covers, peak hours, 7-day outlook, CSV export), review replies, and
  pausing online bookings.
- **Admins:** platform KPIs and charts, listing approval, users and roles, reservation monitoring, reports and an
  activity log.

See `docs/IMPROVEMENT_PLAN.md` for the design system, the algorithms behind each "smart" feature and the security
measures. Photo credits are in `docs/IMAGE_CREDITS.md`.

Other commands:

```powershell
npm test           # unit tests for business logic (vitest)
npm run typecheck  # TypeScript check
npm run build      # production build
npm run db:reset   # wipe and re-seed the database
```

## Optional: AI with Gemini

Everything works without AI. To enable it, put a Gemini API key (from Google AI Studio) in `.env`:

```
GEMINI_API_KEY="AIza..."
```

Both `AIza...` and the newer `AQ.` key formats work. With a key, Gemini (`gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then `gemini-3.5-flash`
if the first fails; override with a comma-separated `SMARTDINE_AI_MODEL`) is used for:

- **Autopilot free-text interpretation**: schema-constrained JSON (budget, guests, time available, diet, spice,
  allergies, dislikes, cuisines, area, day and time), validated with zod, merged with the rule parser (an allergy found
  by either is kept).
- **Autopilot concierge summary**: a few sentences on why plan #1 fits and the main trade-off, written only from the
  computed plan data. It streams in after the plans; the ranking itself stays rule-based.
- **Dining Assistant**: a multi-turn chat. It keeps the conversation history, handles greetings and follow-ups
  ("yes", "show me another option"), carries budget, cuisine, area and party size across turns, and does not repeat
  restaurants it already suggested. Every restaurant fact comes from the database; the model is told to use only those facts.

Without a key, or if a call fails or is refused, both features fall back to deterministic logic. Failures are not
hidden: each assistant reply shows whether Gemini or fallback mode answered and why, and the server log records the
error kind (auth, quota, model, timeout, network) with the key redacted. Keys stay on the server and are never logged. `ai_interactions` stores only truncated prompts and metadata.

## Architecture

```
Browser (mobile-first UI, server components + server actions)
  -> Next.js server (auth, role guards, validation)
     -> src/lib/services  (DB workflows, transactions)
        -> src/lib/logic  (pure, unit-tested business rules)
     -> Prisma -> SQLite (prisma/dev.db)
     -> src/lib/ai.ts (optional Claude adapter with fallback)
```

| Path | Contents |
|---|---|
| `prisma/schema.prisma` | Data model: every SRS section 7 entity plus `Session`, `Report`, `Setting` |
| `prisma/seed.ts` | Labelled demo data, including 8 weeks of **synthetic** crowd history |
| `src/lib/logic/*` | Autopilot scoring, availability/overlap, allergens, time planner, serving schedule, split, crowd baseline, queue matching, free-text parsing |
| `src/lib/services/*` | Reservations, cancellation recovery, queue, orders/serving, groups, deals, assistant retrieval |
| `src/app/actions/*` | Server actions (auth, customer, group, partner, admin, assistant) |
| `src/app/**/page.tsx` | Pages for customer, partner (`/partner/*`) and admin (`/admin/*`) |
| `tests/*` | Unit tests |

### Authentication and roles

- Email and password (bcrypt). Sessions are random tokens in an httpOnly cookie, and only the SHA-256 hash is
  stored in the database.
- Roles are `CUSTOMER`, `PARTNER` and `ADMIN`. Every page and server action checks the role on the server
  (`requireUser` / `requirePartner`). Partners can only change their own restaurant's records.
- Partner restaurants start as `PENDING`. Only `APPROVED` restaurants are listed, bookable, queueable and can publish
  deals (business rule 1).

### Business rules: where they are enforced

| # | Rule | Implementation |
|---|---|---|
| 1 | Unapproved restaurants can't list or take bookings | `status: "APPROVED"` filters, plus checks in `createReservation`, `joinQueue`, `claimDeal`, `createDealAction` |
| 2 | No overlapping active reservations per table | `pickTable`/`overlaps` re-run inside a DB transaction in `createReservation`, `modifyReservation` and `acceptOffer` |
| 3 | Table capacity matches the party size | `pickTable` only considers tables with `capacity >= party` and picks the smallest |
| 4 | Availability is re-checked on the server before confirming | Every booking path recomputes availability inside its transaction |
| 5 | Missing allergen data is not treated as safe | `assessDish` returns `dataMissing` and `CAUTION`; Autopilot treats those dishes as ineligible for allergic diners |
| 6 | Estimates are labelled | `<Estimate>` component shows the basis and how fresh the figure is |
| 7 | Group orders and splits need confirmation | Confirmation checkbox, enforced on the server, before `confirmGroupOrder` |
| 8 | Surplus deals enforce quantity and expiry | `claimDeal` uses an optimistic-concurrency update that cannot oversell |
| 9 | Cancellation offers expire and re-check availability | `processExpiredOffers` and `acceptOffer` (transactional re-check) |
| 10 | AI must not invent operational data | Assistant answers come only from retrieved facts; Autopilot ranking is deterministic |

SQLite serialises writers, so a check-then-insert inside a transaction cannot double-book. Moving to PostgreSQL would
need an exclusion constraint or `SELECT ... FOR UPDATE` (see Limitations).

### Autopilot scoring (SRS 4.2)

Score = 25% budget fit + 25% table and time availability + 20% wait-time fit + 15% food preference + 15% rating.
Each factor is normalised to 0-1. Hard exclusions: wrong area, no table within 30 minutes of the requested time, no
eligible main course (diet, allergy, or missing allergen data), a meal that can't fit the time available, or a cost
more than 20% over budget. The meal is one main per guest. Shared starters and desserts (one per two guests) are added
only while the plan stays within budget and time. Totals use current menu prices plus the restaurant's tax and service
rates. Every plan shows its reasons, its warnings and the score for each factor.

## Feature status

| Feature | Status |
|---|---|
| Auth, roles, partner onboarding, admin approval/suspension | Working |
| Discovery, filters, pagination, comparison (2-4 restaurants) | Working |
| Reservations: slots, capacity matching, modify/cancel with cutoff | Working |
| SmartDine Autopilot: constraints, ranking, reasons, editable plan, confirm, book with pre-order | Working |
| Food customisation: diet, spice, allergies, dislikes, flags, caveats | Working |
| Dining time planner | Working |
| Pre-order and serving sequence (staff advance/override) | Working |
| Virtual queue (rule-based and staff-entered estimates) | Working |
| Group dining: invite code, selections, consolidation, equal/item split | Working (no payment settlement) |
| Cancellation recovery: offer, expiry, atomic re-check | Working (expiry is processed when the dashboard or partner page loads) |
| Surplus deals: quantity, expiry, safety confirmation | Working |
| Crowd prediction | Historical-average baseline on **synthetic demo data**, with a held-out MAE that is a demo metric only |
| AI Dining Assistant | Grounded retrieval; Gemini optional, with a deterministic fallback |
| Notifications | In-app (stored in the DB and shown when a page loads); no push |

## Limitations

- Web app rather than native Android. No push notifications, and offer expiry runs when pages load rather than on a
  background job.
- SQLite only, for local use. For PostgreSQL/Supabase, change the `datasource` provider. Before multi-user
  production, add a DB-level overlap guard (for example `EXCLUDE USING gist` on `tstzrange`).
- No payments, refunds, POS integration, maps or real crowd sensing (SRS 9.2).
- Times use the server's local timezone.
- Allergen information is only as accurate as the data restaurants enter. It is not medical-grade.

See `docs/TEST_CHECKLIST.md` for the manual QA script.
