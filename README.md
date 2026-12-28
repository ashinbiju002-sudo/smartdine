# SmartDine

AI-driven smart restaurant reservation and dining management. This is a **Next.js web MVP** built from
`docs/SmartDine_SRS.md`. Data lives in PostgreSQL on Supabase, it deploys to Vercel, and AI is optional.

> The SRS targets an Android-first app. This project implements it as a mobile-first responsive web app
> (Next.js), as requested. It runs in a phone browser, can be installed from there, and
> has an Android app in `android/` that opens the live site full screen (see `android/README.md`).

## Quick start (local)

Prerequisite: **Node.js 20 LTS or newer** (`node -v`). On Windows: `winget install OpenJS.NodeJS.LTS`, then open a new terminal.

```powershell
cd C:\smartdine
npm install
# copy .env.example to .env and fill in the two SUPABASE_ connection strings and QR_SECRET
npm run setup      # creates the tables; loads demo data only if the database is empty
npm run dev        # http://localhost:3000
```

Demo accounts (created by the seed). **These passwords are public: change them before putting the app online.**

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
- **Restaurant onboarding:** a five-step application (account, email code, restaurant details, documents, review) that
  can be saved and finished later, with a status page and timeline.
- **Admins:** platform KPIs and charts, partner verification (documents, duplicates, decisions and history), users and roles, reservation monitoring, reports and an
  activity log.

See `docs/IMPROVEMENT_PLAN.md` for the design system, the algorithms behind each "smart" feature and the security
measures. Photo credits are in `docs/IMAGE_CREDITS.md`.

Other commands:

```powershell
npm test           # unit tests for business logic (vitest)
npm run typecheck  # TypeScript check
npm run lint       # ESLint
npm run build      # production build
npm run db:migrate # apply new migrations to the database in .env
npm run db:status  # show which migrations are applied
```

Tests start their own throwaway local PostgreSQL and never use the database in `.env`. Local development does use
it, so `npm run dev` reads and writes the same data as the deployed site unless you point `.env` at another project.

## Database changes

Edit `prisma/schema.prisma`, add a folder with a `migration.sql` under `prisma/migrations`
(`npx prisma migrate diff` can write it), run `npm test`, then `npm run db:migrate`. A new table also needs
`ALTER TABLE "Name" ENABLE ROW LEVEL SECURITY;` so that Supabase's public API cannot read it. Do not run
`prisma db push` or `prisma migrate reset` against the live database.

## Deploy to Vercel

1. Import the GitHub repository in Vercel. `vercel.json` runs the functions in Frankfurt, next to the database.
2. Add these environment variables for Production: `SUPABASE_DATABASE_URL`, `SUPABASE_DIRECT_URL` and `QR_SECRET`
   (the same value as in `.env`, or existing QR codes stop working). Optional: `GEMINI_API_KEY`,
   `SMARTDINE_AI_MODEL`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and
   `APP_URL` (your site's address, for links in emails).
   Partner applications also need `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET`.
   Email (the `SMTP_` settings and `MAIL_FROM`) is optional. With it, each booking emails the diner, the restaurant
   owner and every active administrator, and partner applicants must confirm an emailed code. Without it applicants
   can still submit, and administrators see their address marked "Not verified".
3. Preview deployments would use live data if they had these variables; give them a separate Supabase project.
4. Change the demo account passwords, then deploy. Migrations are not run by the build: run `npm run db:migrate` first.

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
     -> Prisma -> PostgreSQL on Supabase (pooled connection)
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
- Partner restaurants start as `DRAFT` and become `PENDING` on submission. Only `APPROVED` restaurants are listed,
  bookable, queueable and can publish deals (business rule 1).

### Partner verification

- `src/lib/services/verification.ts` is the only code that changes an application's status, a restaurant's status or the
  Verified badge. Allowed steps are in `src/lib/logic/verification.ts`; every step is kept in `VerificationEvent`, which
  the database refuses to edit or delete.
- Documents go to the private `partner-documents` bucket. `/documents/[id]` checks the viewer (the applicant or an
  admin), records admin views, and redirects to a link that lasts 60 seconds. Restaurant photos use a public bucket.
- Restaurants approved before verification existed (`listedBeforeVerification`) stay listed without the badge until they
  apply and are approved.
- Suspension stops new bookings, payments and QR check-in. Existing bookings can still be cancelled and refunded.
- `/api/cron/verification` runs daily: expiry reminders at 30, 7 and 0 days, and deletion of old files (removed 30 days,
  rejected 90, abandoned drafts 180). It never suspends anyone.
- Mobile numbers are not verified, uploaded files are not virus-scanned, and `/partner-terms` and `/privacy` are drafts
  that need review before real partners rely on them.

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

Bookings re-check availability while holding PostgreSQL advisory locks for the restaurant and the diner, which work across
server instances. As a backstop, the `Reservation_no_table_overlap` constraint refuses overlapping bookings of a table.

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
| Auth, roles, admin approval/suspension | Working |
| Partner applications, document review, Verified badge | Working (needs Supabase Storage; email codes need SMTP settings) |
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
| Notifications | In-app (stored in the DB and shown when a page loads), plus email for new bookings when SMTP is set; no push |

## Limitations

- The Android app shows the website and needs a connection. No push notifications, and offer expiry runs when pages load rather than on a
  background job.
- No POS integration or real crowd sensing (SRS 9.2). Payments are Razorpay test mode; the map only sets a restaurant's location.
- Do not add a route-level `loading.tsx`: with Next.js 15.5 in production it made links and form redirects stall at random.
- One timezone for all restaurants (`APP_TIMEZONE`, default Asia/Kolkata).
- Allergen information is only as accurate as the data restaurants enter. It is not medical-grade.

See `docs/TEST_CHECKLIST.md` for the manual QA script.
