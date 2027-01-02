# SmartDine work history

## Session 1 - 2026-12-15

### Request
Read `SmartDine_SRS_and_Claude_Prompt.pdf` (SRS and Claude Code master prompt) and create a Next.js web app.

### Findings at the start
- `C:\smartdine` held only the PDF and an `Antigravity IDE` folder (IDE binaries). There was no existing code.
- **Node.js and npm are not installed**, so nothing could be installed, built or tested this session.
- The engineering standards file named in the prompt (`D:\Claude-Engineering\Website-Engineering-System\standards\INDEX.md`) does not exist. Standard practices were used instead.

### Decisions (made with the project owner)
| Topic | Decision | Reason |
|---|---|---|
| Platform | Next.js 15 web app, mobile-first (not native Android) | Owner asked for a Next.js web app |
| Backend | Prisma + SQLite, local only | Owner wants a local-only setup with no cloud accounts or keys |
| Node install | Owner will install Node themselves | Owner's choice |
| Auth | Own email/password auth (bcrypt) with DB sessions; the cookie token is stored as a SHA-256 hash | Works locally with no external provider |
| AI | Optional Gemini adapter (`gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then `gemini-3.5-flash`), off unless `GEMINI_API_KEY` is set; rule-based fallback everywhere | SRS requires a fallback and grounding; the app must work without keys |
| Notifications | In-app (DB rows shown when a page loads) | SRS allows polling for the MVP |
| Crowd prediction | Historical-average baseline on labelled synthetic data, plus a held-out MAE (demo only) | SRS 4.3: no real data, so no accuracy claims |
| Process | Built directly, skipping the prompt's "plan and wait for approval" step | Owner asked for the app directly |

### What was built

**Config**
- `package.json`, `tsconfig.json`, `next.config.mjs`, `vitest.config.ts`
- `.env`, `.env.example` (no secrets), `.gitignore`

**Database** (`prisma/`)
- `schema.prisma`: every SRS section 7 entity, plus `Session`, `Report` and `Setting`.
- `seed.ts`: 7 restaurants (6 approved, 1 pending) in Kochi areas, with tables and menus. Some dishes deliberately have no ingredient data, to exercise the missing-allergen rule.
- The seed also creates demo users, reservations, a pre-order, a queue, a group (`FRDAY7`), surplus deals and 8 weeks of synthetic crowd history.

**Pure business logic** (`src/lib/logic/`, unit-tested)
- `availability.ts`: overlap check, slot generation, opening-hours check, picks the smallest table that fits.
- `allergens.ts`: diet, spice, allergy and dislike checks; missing ingredient data is never treated as safe.
- `autopilot.ts`: SRS 4.2 weighted scoring, hard exclusions, meal building, pricing with tax and service, reasons.
- `timePlanner.ts`: meal-duration estimate and which dishes fit the time available.
- `serving.ts`: course schedule (start time = serve time minus prep); statuses only move forward one step at a time.
- `split.ts`: equal and by-item bill splits that always sum exactly to the total.
- `crowd.ts`: weekday/hour baseline forecast with confidence and held-out MAE.
- `queue.ts`: rule-based wait estimate; matches a waiting party to a released table.
- `prefsParse.ts`: rule-based reading of free-text preferences.
- `intent.ts`: detects what an assistant question is about and which restaurants it names.

**Services with database transactions** (`src/lib/services/`)
- `reservations.ts`: create, modify and cancel bookings, re-checking availability inside a transaction; partner status changes.
- `recovery.ts`: cancellation recovery offers, expiry, and accept/decline with an atomic re-check.
- `queue.ts`: join and leave the queue, estimates, staff actions.
- `orders.ts`: pre-orders, the serving plan, kitchen status updates and overrides.
- `groups.ts`: invite codes, selections, consolidating choices, splits, the confirmed group order.
- `deals.ts`: claims that cannot oversell (optimistic concurrency).
- `autopilot.ts`: loads candidate restaurants; AI interpretation with zod validation.
- `assistant.ts`: retrieves facts from the database, with optional AI summarising them.
- `menu.ts`: converts menu items and user preferences.
- `src/lib/ai.ts`: Claude adapter with typed error handling and fallback.
- `src/lib/auth.ts`: sessions and role guards (`requireUser`, `requirePartner`).
- `src/lib/notify.ts`, `src/lib/format.ts`, `src/lib/result.ts`: helpers.

**Server actions** (`src/app/actions/`): `auth`, `customer`, `group`, `partner`, `admin`, `assistant`.

**Pages**
- Customer: `/`, `/login`, `/register`, `/restaurants`, `/restaurants/[id]`, `/compare`, `/autopilot`, `/dashboard`, `/reservations/[id]`, `/groups`, `/groups/[code]`, `/deals`, `/assistant`, `/profile`, `/notifications`
- Partner: `/partner`, `/partner/onboarding`, `/partner/kitchen`, `/partner/menu`, `/partner/tables`, `/partner/deals`, `/partner/settings`
- Admin: `/admin`, `/admin/users`
- Shared components: `SiteHeader`, `ui.tsx` (Flash, StatusBadge, Estimate label, Empty, PageHeader, AllergyCaveat), `RestaurantForm`, `AssistantChat`
- Styling: `globals.css` with warm neutrals, a gold accent and charcoal text, a mobile bottom nav, and no emoji icons.

**Tests** (`tests/`)
- `availability.test.ts`
- `allergens.test.ts`
- `autopilot.test.ts`
- `split-serving-crowd-queue.test.ts`
- `prefs-intent.test.ts`

**Docs**: `README.md`, `docs/SmartDine_SRS.md` (Part I in markdown), `docs/TEST_CHECKLIST.md`, and this file.

### Status at end of session
- All source files are written. **Not installed, not built, not type-checked, not tested**, because Node.js is missing.
- Test expectations were traced by hand against the logic only.
- Manual checklist items in `docs/TEST_CHECKLIST.md` have not been run.

### Known limitations
- Web app, not native Android, so there are no push notifications.
- An expired table offer is only picked up when someone opens a dashboard page; there is no background job.
- SQLite only; PostgreSQL would need a database-level overlap constraint.
- No payments, POS integration, maps or real crowd sensing (excluded by SRS 9.2).
- Times use the server's local timezone.

### Next steps
1. Install Node.js 20 LTS or newer: `winget install OpenJS.NodeJS.LTS`, then open a new terminal.
2. In `C:\smartdine`, run `npm install`, then `npm run setup`, then `npm run dev`.
3. Run `npm test`, `npm run typecheck` and `npm run build`, and fix any errors they report.
4. Work through `docs/TEST_CHECKLIST.md` by hand.
5. Optional: add `GEMINI_API_KEY` to `.env` to try the AI features.

## Session: premium redesign and platform upgrade (2026-12-15)

Node.js was already installed; `npm install`, `npm run setup` and `npm run dev` all ran successfully.

### Delivered
- New design system (`src/app/globals.css`), SVG icon set, dependency-free SVG charts, local photography.
- Rebuilt pages: home, restaurant search, restaurant detail with a floor-plan booking widget, booking confirmation,
  customer dashboard, reservation history, favourites, notifications and settings, profile, sign-in and register.
- New partner pages: reservations, floor and table editor, customers, analytics with CSV export, reviews; plus
  settings, menu and overview updates.
- New admin pages: overview analytics, restaurants, users and roles, reservations, reports, activity log, CSV report.
- New logic: recommendations, analytics, gap-aware table allocation, floor layout, next-free-table estimate.
- Security: booking lock, duplicate-booking guard, conditional status updates, sign-in rate limiting, timing-safe
  sign-in, safe redirects, CSP and security headers, session cleanup, password change, audit log, RBAC guards.
- Schema changes are additive (`Favorite`, `ActivityLog` and new columns). The seed adds 90 days of history.
  Database backups are in `prisma/backups/` (git-ignored).

### Verification
`tsc` clean, unit tests passing, every route crawled per role, a headless-browser E2E flow, a concurrency test and
desktop and mobile screenshots. Details are in `docs/IMPROVEMENT_PLAN.md` section 6.

## Session 3 - 2026-12-16: QA pass, design polish, responsive fixes

### Functional bugs found and fixed
| Bug | Where | Fix |
| --- | --- | --- |
| Booking errors never shown: `withMessage` put `?error=` after `#book`, so the message landed in the URL hash | `src/lib/format.ts` | Message goes before the fragment; old ok/error params are replaced. Unit-tested |
| Partner could seat (or mark no-show) a booking days in the future | `setReservationStatus`, partner pages | Seat from 60 min before start until end; no-show only after start time (`src/lib/logic/seating.ts`). Buttons hidden when not allowed |
| Report with an unknown restaurant id crashed (FK error, HTTP 500) | `reportAction` | Restaurant checked first |
| Changing a booking skipped rules a new booking has: overlap with the diner's other bookings, 90-day limit, paused/unapproved restaurant, non-integer party | `modifyReservation` | Same checks as `createReservation` |
| Opening hours that can't fit one sitting (or open = close) were accepted, leaving zero slots | `parseRestaurant` | Rejected; overnight hours still allowed |
| Table could be taken out of service with upcoming bookings on it | `toggleTableAction` | Refused with a count of bookings to move |
| Blank queue party size gave "Parties of 0 can't be seated" | `joinQueue` | Integer check, clear message |
| Pre-order cancel could overwrite a kitchen start (race) | `cancelOrder` | Conditional update |
| Double-tap on favourite could throw | `toggleFavoriteAction` | `deleteMany` |
| Partner overview: Cancel had no confirmation | `partner/page.tsx` | Confirm dialog |

### Responsive fixes
- Home hero: `.hero-home .inner` padding shorthand removed the container's side padding on phones (text touched the edges).
- Autopilot and partner menu forms: inline `gridColumn: span N` created extra columns on 1-column phone grids (overflow). Now `.span-2/.span-3`, desktop only.
- Assistant suggestion buttons, menu dish rows and pre-order quantity inputs overflowed at 390 px.
- KPI tiles: two per row on phones instead of four full-width cards.
- Booking ticket: reference label aligned on phones.

### Design polish (unslop / impeccable, polish mode, existing brand kept)
- No uppercase letter-spaced labels; weights capped at 600; no italic emphasis.
- Removed: coloured button glow, toast side stripe, hover zoom/lift on cards and photos, hero slow-zoom, `transition: all`.
- Sparkle "AI" icons replaced: Autopilot uses a route icon; "Smart pick" is "Best fit"; decorative sparkles removed.
- Home: kicker labels above section headings removed; trailing periods dropped from headings.
- Dashboard title "Hello, Demo" is now "Overview"; KPI change shows +/- instead of ▲▼ glyphs; stat icons are quiet inline glyphs.

### Verification
- `tsc` clean, 87 unit tests pass (5 new), `npm run build` succeeds, design detector reports no issues.
- 96 page loads (guest, customer, partner, admin at 1280 / 768 / 390 px): no server errors, no horizontal overflow.
- Headless flow tests: booking, duplicate refusal, modify, pre-order, cancel, favourites, profile, notifications, search, autopilot, compare, assistant, groups, queue, report, sign-out; partner validation and admin guards.
- Demo database restored from `prisma/backups/dev.before-qa-2026-12-16.db` after testing.

## Session 3b - 2026-12-16: visual redesign (black + cobalt)

The user found the previous look still "AI-like" and asked for a professional look: proper padding, professional colours, no sandy backgrounds and no icons or emoji in buttons. The references they chose were Resy, Tock and Airbnb. Palette chosen: black + cobalt blue.

### Design system (`src/app/globals.css`)
- Token values replaced; the token names stay, so no markup changed:
  - Surfaces are white (`--bg`) and cool grey (`--bg-deep` #f4f5f7, `--surface-2` #f7f8fa). The ivory and sand backgrounds are gone.
  - Text is near-black (#0b0d12, `--ink`); muted text is #5f6675.
  - Lines are #e6e8ec and #d3d7de.
  - The accent is cobalt (#1f4fd6), held in `--ember`. The legacy aliases `--gold*` point at it.
  - Chart series are cobalt and teal.
  - Radii are 8 / 12 / 16 px; shadows are neutral.
- Every remaining warm hex and warm rgba value was remapped to a cool equivalent, in the CSS and in inline TSX styles (8 files) and in `layout.tsx` themeColor.
- Font: Hanken Grotesk, self-hosted as variable woff2 files in `public/fonts` (latin and latin-ext). It is used for every voice; `--serif` now aliases the sans. Plus Jakarta Sans was tried first and dropped because the detector flags it as an overused AI default.
- Type: body text is 16px. h1 is 700 weight with -0.025em tracking. Paragraphs use `text-wrap: pretty` and headings use `text-wrap: balance`.

### Components
- Buttons:
  - Primary is black (`.btn`, `.btn-gold`, `.btn-primary`); `.btn-accent` is the cobalt variant.
  - Radius is 10px instead of pills, and min-height is 44px.
  - Labels are text only. Icons inside `.btn` are hidden. An icon-only button must add `btn-icon` (the partner reservations previous/next day buttons do).
- Header: solid white bar, 72px tall. Navigation is grey text with no icons; the active page is black with a 2px underline. The wordmark is all ink.
- Restaurant cards: Airbnb-style. A 4:3 rounded photo with the details below and no card box. Hover dims the photo instead of zooming.
- Home hero:
  - The photo is full-bleed with no rounded bottom.
  - The scrim is darker on the left so the headline stays readable.
  - The search panel is plain white with dividers between fields.
- Dashboards: the side nav has no box, and its active item has a grey fill. Stat tiles have no icons and larger numbers.
- Selections: chips, time slots and the role picker show black when selected.
- Favourite heart is red when saved.
- Nested cards removed. Panels inside a `.card` (card-flat, rec-dish, info-tile, floor, alert, deal impact stats) lose their border and keep a grey fill.
- Login/register: the icon tile above the heading was removed, and the role picker has a 24px gap below it.
- Data tables: the first column does not wrap (times such as "7:30 pm").

### Spacing
- The container is up to 1280px wide, with 20 / 32 / 40 px side gutters at phone / tablet / desktop.
- Main padding is 40px above and 96px below.
- Cards have 24px padding (20px on phones).
- Grid gaps are 24px, split layouts have 40px gaps, and large stacks have 72px gaps.

### Tooling
- The Impeccable design hook is installed: `.impeccable/config.json`, local consent in `.impeccable/config.local.json`, wired into the `.claude` settings. It starts after Claude Code restarts.

### Verification
- `tsc` clean, 87/87 tests pass, and `npm run build` succeeds.
- Crawl: 93 page loads (guest, customer, partner, admin at 1280 / 768 / 390 px), with 0 failures and no horizontal overflow.
- The detector's source scan is clean. The live scan of /login, /register, /deals and a restaurant page is clean after the fixes.
- Known detector notes, kept on purpose:
  - The hero text contrast is measured against the raw photo, not the scrim.
  - The cuisine rail's last card is clipped as a scroll hint.

### Open items
- Suspending a restaurant leaves its future bookings confirmed (product decision pending).
- No PRODUCT.md or DESIGN.md yet. Create them with `/impeccable init` and `/impeccable document`.
- Restart Claude Code so the design hook loads.
## Session 4 - 2026-12-16: partner portal redesign, unslop pass, admin console shell

### Requests, in order
1. Redesign the partner portal into a professional SaaS workspace (pasted brief): grouped sidebar, top bar, Overview command centre, and new or reworked pages for every partner area. Keep auth, RBAC, business logic and real data. No fake statistics or fake AI.
2. Rearrange the kitchen "New orders" column.
3. Add the Uiverse.io theme switch (JkHuger, "old-falcon-20", MIT) to the partner top bar.
4. Run `/unslop` on the partner portal ("go further").
5. Run `/unslop` on the rest of the project: diner site and admin console (polish mode). Decisions: keep blue for diners and admin; give admin its own console shell.

### Partner portal (`src/app/partner/*`, `src/components/partner/*`)
- **Shell**
  - `PartnerShell` (server) and `PartnerFrame` (client) provide the shell. The sidebar has four groups: Workspace, Restaurant operations, Business management, Preferences.
  - Nav items show live counts. The rail collapses, and the state is kept in the `pt_nav` cookie so the server renders it the same way. Phones get a slide-out menu.
  - The top bar has a breadcrumb, guest search, the date, open/closed/paused status, notifications and a profile menu.
  - The site header and footer are hidden inside the portal with `:has(.pt-app)`.
- **Pages**
  - Overview: KPIs, today's reservations table with search, filter, sort, pages and a row menu with confirmed cancel. Also quick actions, the walk-in wait, charts and Smart insights. Each insight is labelled Historical average, Rule-based or Live data, and no AI is used.
  - Reservations: day and week views, plus a detail drawer.
  - Walk-in Queue (new page).
  - Floor & Tables: live states, available / reserved within 2 h / occupied / out of service.
  - Menu: grid and list views, filters, and an edit drawer.
  - Kitchen: four columns, New, Preparing, Ready, Completed.
  - Deals: Active, Scheduled and Ended tabs, plus create and edit.
  - Reviews: filters.
  - Settings: grouped sections.
  - Help & Support (new page).
- **Server actions**
  - `updateMenuItemAction` accepts full dish fields.
  - New `updateDealAction`. It is scoped to the partner's own restaurant, and portions can never drop below those already claimed.
- **Kitchen "New orders"**: one ticket per order, with courses in serving order and a start button on each. The start-time override sits behind "Adjust start". The order that has to start soonest comes first.
- **Theme switch** (`ThemeSwitch.tsx`)
  - Placement: partner top bar only. Classes are prefixed `pt-theme__`, and the choice is kept in the `pt_theme` cookie.
  - The full-screen "difference" layer ignores clicks, so the portal stays usable when it is on.
  - The switch counter-inverts itself, so it keeps its own colours while the layer covers it.
  - The credit comment is kept in the TSX and the CSS.
- **Unslop direction**: steady, exact, a little warm; the host stand and the kitchen pass. Changes:
  - Neutral palette: graphite.
  - Accent: forest green #14532D is the one accent.
  - Fonts: IBM Plex Sans (interface) and IBM Plex Mono. Instrument Sans was tried first; the design hook flagged it as overused.
  - Spacing on the 4px grid, and weights between 400 and 600.
  - Stat cards show numbers only.
  - Badges and source labels are quiet.
  - One main chart, "Covers by hour, rest of today".
  - Signature detail: table chits.
- **Tests**: new `tests/partner-portal.test.ts` (operating status, table states, helpers).

### Diner site and admin console
- **Admin shell**
  - New `src/components/admin/AdminShell.tsx` reuses `PartnerFrame` with the `pt-admin` blue variant. `PartnerFrame` gained the `cookiePath` and `className` props.
  - The admin layout imports `partner.css`.
  - Every admin page still guards itself with `requireUser(["ADMIN"])`.
- **Admin overview**
  - "Bookings made" is the main chart.
  - Pre-order value and sign-ups are grey, with the last bar in the accent.
  - In ranked bars, only the leader is in the accent.
- **`globals.css`**
  - Weights: 700 is now 600, and h2/h3 are 500.
  - Negative tracking on small text is removed.
  - Spacing is on the 4px grid.
  - Badges are neutral, with meaning carried by the text colour.
  - Footer: the logo tile is white on the dark background, and the surplus pill is now a text link.
  - IBM Plex Mono is used for `--mono`.
  - New `.chit` class for table labels on the dashboard ticket and the reservation page.
- **Copy**: dropped the trailing period from one-sentence subtitles (9 in the partner portal, 12 elsewhere). Autopilot cuisine labels are capitalised.
- **Shared components**
  - `KpiTile` icon is optional.
  - `BarChart` has a new `highlightLast` prop.
  - The `RankBars` label weight is now 500.

### Fonts (`public/fonts`)
- Added: `ibm-plex-sans-latin-wght.woff2`, `ibm-plex-mono-latin-400.woff2`, `ibm-plex-mono-latin-500.woff2`.
- Removed: the Inter and Instrument Sans files, which are no longer used.
- No npm packages were added.

### Verification
- `tsc` is clean, 94/94 tests pass and `npm run build` succeeds.
- Screenshots in headless Edge:
  - All partner pages at 1440 or 1280 px. The phone check at 390 px covered Overview, Reservations, Kitchen and Menu.
  - Admin overview at 1440 px; the phone screenshot was taken but not reviewed.
  - Diner dashboard, Explore, Autopilot and the home page at 1440 and 390 px.
  - No horizontal overflow or script errors on any captured page.
- Not checked visually: the final widening of the Explore date field, the other admin pages, and Deals, Assistant, Compare, Groups, Favourites, Profile and Notifications after the global pass.
- Not clicked through: the two new save actions (edit dish details, edit deal) were typechecked only.
- The temporary test sessions created for screenshots were deleted.

### Not implemented (no data or backend for them)
- Partner-created reservations.
- Menu item images.
- "Cleaning" and red "Unavailable" table states.
- Payment settings.
- Switching between restaurants.

### Open items
- `.impeccable/config.json` still lists an `overused-font` exception for Inter, which is no longer used.
- The theme switch is the loudest element in the partner top bar. A quieter variant is worth considering.
- The dev server is stopped.

## Session 5 - 2026-12-16: Gemini integration, conversational assistant, Autopilot AI and redesign

### Requests, in order
1. Switch the AI features from Anthropic to Gemini.
2. Fix the Dining Assistant, which repeated the same restaurant list for every message, and make it conversational.
3. Verify the new `AQ.`-format Gemini key and finish the integration.
4. Add Gemini to Autopilot.
5. Unslop the Autopilot page (polish mode, existing brand kept).

### AI provider (`src/lib/ai.ts`)
- `@anthropic-ai/sdk` was removed and `@google/genai` added (v3.10.0). The env var is now `GEMINI_API_KEY`; `ANTHROPIC_API_KEY` is gone from `.env` and `.env.example`.
- `AQ.` keys work as ordinary API keys. The SDK sends them in `x-goog-api-key`; sending one as a Bearer token returns 401.
- Root cause of the assistant bug: the first default model, `gemini-flash-latest`, returns 404 for this key, and every failure fell back silently to the rule-based reply. `gemini-2.5-flash` also returns 404 ("no longer available to new users").
- Model chain, tried in order: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.5-flash`. `SMARTDINE_AI_MODEL` accepts a comma-separated override.
- Retries and timeouts:
  - The next model is tried on 404, 429, 5xx, timeout or network errors.
  - A fast 503 ("high demand") gets one retry on the same model after 1.2 s.
  - Each attempt has a 15 s timeout; after 40 s in total the fallback is used.
- `thinkingLevel` is set to MINIMAL for speed. A model that rejects it is retried without it.
- Errors are classified as auth, quota, model, timeout, network, blocked, server or bad_request, and logged with the key redacted. An invalid key comes back as HTTP 400 and is classified as auth.
- New exports:
  - `aiChat`: multi-turn chat with history.
  - `aiJsonResult`: JSON output that keeps the failure reason.
  - `aiProviderStatus`: the last success and last error for this server process.
  - `describeAiError`: a readable reason for the UI.
- `aiComplete` and `aiJson` keep their old signatures.

### Dining Assistant
- New `src/lib/logic/conversation.ts` (pure, tested):
  - `detectAct` recognises greetings, thanks, goodbyes, yes, no and "another option".
  - Filters are read from each message: budget, cuisine and area (matched against database values), veg or non-veg, party size.
  - `mergeFilters` carries filters across turns, with newer messages overriding older ones.
  - `matchCatalog` filters the restaurant list.
- `src/lib/services/assistant.ts` was rewritten:
  - Gemini receives the last 12 turns of the conversation.
  - It also receives a catalogue of every approved restaurant, tagged "matches filters" or "already suggested", plus the detail facts for the current message: menus, hours, free tables, deals, bookings.
  - Strict grounding rules: it may not invent restaurants, prices or availability, and it cannot make bookings itself; it points to "Reserve a table".
  - Follow-ups like "there" or "it" resolve to the restaurant suggested most recently.
  - Area names are removed before matching restaurant names, so "Fort Kochi" does not match "Trattoria Fort".
- The rule-based fallback now greets properly and suggests at most 3 restaurants not yet suggested; for "another option" it suggests 1. Only restaurants actually recommended count as suggested.
- `src/app/actions/assistant.ts` validates the conversation sent from the browser with zod (length caps); restaurant names are checked against the database in the service.
- `src/components/AssistantChat.tsx`:
  - Sends the history and the suggested names with each question, keeping the most recent suggestion last.
  - Each reply shows "Gemini · model" or "Fallback mode · reason".
- `src/app/assistant/page.tsx`: the banner shows the configured model and the last Gemini error, if any.
- `ai_interactions.model` records `fallback:<kind>` when Gemini failed.

### Autopilot AI
- Free-text reading now also extracts area (from the areas in the database), day offset and time, alongside budget, guests, time available, diet, spice, allergies, dislikes and cuisines.
  - The prompt includes today's date.
  - Budget is the total for the party ("3k" = 3000).
- New `src/lib/logic/whenWhere.ts` is the rule-based backup for area, day and time: tomorrow, weekday names, "8pm", "9:30 am", lunch, dinner.
- `interpretFreeText` returns `when`, `model` and `aiError`; the page fills the area, date and time fields from it.
- New `summarizePlans`: Gemini writes a short "Concierge" comparison of the ranked plans.
  - It sees only the computed plan data and never changes the ranking.
  - It streams in through `<Suspense>` after the plans.
  - It is logged as `AUTOPILOT_SUMMARY`.
- Money strings use one format (`₹2,000`) in `src/lib/logic/autopilot.ts`, `prefsParse.ts` and the service.

### Autopilot redesign (`src/app/autopilot/page.tsx`, `.ap-*` block at the end of `globals.css`)
- Audit findings:
  - The 6 plan cards were identical, with 30 cobalt bars.
  - Prices mixed "Rs" and "₹".
  - Sentences ran together ("60 min.No wait").
  - The free-text box was buried at the bottom of the form.
  - The form was one undivided block.
- The form puts "Describe your meal" first, then groups the fields under "Party and time", "Food" and "Allergies".
- "Read from your description" shows the result as tags with the provider name, or the fallback reason.
- Plan #1 is a single "Best match" card:
  - Name, area, mono table chit and the score in cobalt.
  - The Concierge summary, reasons, and timing rows (meal, table held, wait, walk-in queue).
  - Grey score bars with each factor's weight.
  - The suggested meal laid out as a bill, with editable quantities and the booking form for diners.
- Plans #2-6 are compact expandable rows: rank, name, area, chit, total, score.
- The excluded list is renamed "Restaurants left out by your constraints".
- Components in the page: `PlanFacts`, `Breakdown`, `MealBill`, `SummaryPending`, `PlanSummaryCard`.

### Tests
- New: `tests/conversation.test.ts` (8) and `tests/when-where.test.ts` (5). The total is 107/107 passing, and `tsc` is clean.

### Verification (live Gemini calls; the key was never printed)
- Assistant, multi-turn: a greeting with no list; seafood under ₹800; "yes"; "another option" without repeats; cheaper in Edappally; a real free table tonight; thanks. Every reply came from `gemini-3.5-flash-lite`.
- Autopilot: "italian in fort kochi around 8pm tomorrow, no dairy, budget 3k" read as ₹3,000, 2 guests, dairy, Italian, Fort Kochi, 2026-12-17 20:00. The Concierge summary rendered through the dev server.
- Forced failures:
  - A wrong model name showed "Gemini model … is not available to this API key".
  - An invalid key was reported as an auth error.
  - The fallback replies stayed usable in both cases.
- Autopilot screenshots at 1440 px in headless Chrome, before and after. No browser console errors.

### Open items
- Gemini latency is 1-10 s, with occasional upstream 503 and 504 errors at peak; one assistant reply took 58 s before the timeout and retry changes.
- Without Gemini, the rule parser misses budgets written like "3k".
- Restaurants have no "veg only" field, so veg searches can suggest mixed restaurants; only their veg dishes are shown.
- Mobile layout of the new Autopilot page is not screenshot-verified: headless Chrome won't go below about 500 px, and the site's CSP blocks iframes. The diner booking form in the bill was not seen rendered.
- The Next.js dev overlay showed an "Issues" badge in two screenshots; no console errors were found and the cause wasn't identified.
- The Gemini key pasted in chat early in the session should be revoked; replace it if it is still the key in `.env`.
- The dev server is stopped.

## Session 6 - 2026-12-19: 3D floor plan and per-restaurant interior designer

### Requests
1. Add an interactive 3D view next to the existing 2D table editor, with a **2D View | 3D View** toggle for partners (edit) and diners (pick a table). Both views use the same tables and positions.
2. Add an Interior Designer so each restaurant can model its real room (walls, windows, doors, furniture, decor, lighting, materials, dimensions). Diners see the published version, with seat characteristics.
3. Check for issues.

### Decisions (made with the project owner)
| Topic | Decision | Reason |
|---|---|---|
| 3D stack | three 0.187, @react-three/fiber 9, @react-three/drei 10 | Compatible with React 19.3 and Next 15.5 |
| Sync | One in-memory layout state rendered by both views, with one Save path (`saveFloorLayoutAction`) | No duplicate records; the views cannot drift apart |
| Interior storage | `RestaurantInterior` row per restaurant: zod-validated JSON with `draft` and `published` columns | Atomic saves, cheap publish, follows the SQLite String+validation pattern |
| Publishing | Draft + Publish | Half-finished redesigns stay invisible to diners |
| 2D interior | Existing 2D grid placed to scale inside an SVG of the room ("room underlay") | Keeps every 2D interaction while showing walls and openings |
| Customer colours | Green available, red reserved, orange occupied, blue selected | As requested |
| Partner colours | Unchanged portal tokens (reserved is blue) | Blue already means "reserved" across the partner portal |

### Database (additive, applied with `prisma db push`)
- `RestaurantTable.shape` (`auto | round | square | rect`; `auto` derives the shape from capacity).
- `RestaurantTable.features`: comma list of `window, garden, private, outdoor, family, booth`.
- New model `RestaurantInterior { restaurantId @unique, draft, published?, version, publishedAt? }`.
- Backups taken first: `prisma/backups/dev-before-3d-20261219.db` and `prisma/backups/dev-before-interior-20261219.db`.

### What was built

**Logic** (unit-tested)
- `src/lib/logic/floor.ts`: `resolveShape`, `TABLE_SHAPES`, and the `shape` and `features` fields on `FloorTable`.
- `src/lib/logic/floor3d.ts`: table footprints and chair placement, generated from seat count. Chairs never overlap and stay inside their 3 m cell.
- `src/lib/logic/availability.ts`: new `OCCUPIED` slot state for seated parties. `bookingsBetween` now also returns `status`.
- `src/lib/interior/catalog.ts`: object catalog and constants, with no zod, so client bundles stay small.
- `src/lib/interior/schema.ts`: zod document schema (max 300 objects, 200 KB). Every window and door must sit in a wall.
- `src/lib/interior/geometry.ts`: room frame in metres, grid-to-room mapping, wall endpoints, clamping openings to their wall, the wall-fade test and `normalizeOpenings`.
- `src/lib/interior/defaults.ts`: starter room derived from each restaurant's own tables and zones. Finishes vary by a per-attribute hash of the restaurant id.
- `src/lib/interior/load.ts`: partners get draft, then published, then default; diners get published or default only.

**Server**
- `src/app/actions/interior.ts`: `saveInteriorDraft`, `publishInterior`, `discardInteriorDraft`. The restaurant always comes from `requirePartner()`.
- `saveFloorLayoutAction` also saves `shape` and `features`; `updateTableAction` accepts `features`.

**UI**
- `src/components/floor3d/FloorViews.tsx`: 2D/3D toggle with the choice remembered, WebGL detection, a lazy-loaded and error-guarded 3D view, and 2D as the default and fallback.
- `src/components/floor3d/Floor3D.tsx`:
  - Tables with generated chairs, status rings and orbit, pan and zoom.
  - Reset, Top and Zoom buttons.
  - Drag-to-move in partner edit mode, snapped to the grid and swapping on collision.
  - Labels are compact pills, with a detail card on hover or selection.
  - Lighting uses a Lightformer-only environment, so nothing is downloaded under the CSP.
- `src/components/floor3d/Interior3D.tsx`:
  - Walls are extruded with real openings: arched windows, and notches for doors.
  - Glass windows; single, double, exit and staff doors.
  - Furniture (sofa, booth, reception), decor (plant, vase, art, column, divider) and lighting (pendant, chandelier, floor lamp, sconce). Only the first 6 fixtures cast real light.
  - Walls fade when they block the camera.
  - TransformControls gizmo for moving and rotating in the designer.
- `src/components/floor3d/materials.ts`: procedural floor textures (oak, walnut, herringbone, marble, terrazzo, concrete, carpet) and cached materials.
- `src/components/interior/RoomPlan2D.tsx`: to-scale SVG of the room plus `RoomUnderlay`, used by `FloorEditor` and `BookingWidget`.
- `src/components/interior/InteriorDesigner.tsx`, `Plan2DEditor.tsx`, `PropertiesPanel.tsx`; page `src/app/partner/interior/page.tsx`; nav item "Interior".
  - Toolbar: Add Wall, Window, Door, Furniture and Decoration; Room Settings; Undo/Redo (100 steps, Ctrl+Z / Ctrl+Shift+Z); Preview; Save Layout; Publish; Discard draft.
  - Editable 2D plan: drag to move, wall endpoint handles, windows and doors slide along their wall, arrow keys nudge, R rotates.
  - Properties panel for size, position, rotation, style, material and colour, plus room settings including "Fit outer walls to room size".
- `FloorEditor`: Shape select and Seating checkboxes for seat features. `BookingWidget`: feature chips in the tooltip, screen-reader label and summary card.
- Styles: `.view-toggle`, `.floor3d*`, `.f3d-*`, `.room-underlay`, `.floor.in-room`, `.room-plan`, and the `.id-*` / `.ip-*` designer blocks in `globals.css`.

### Tests
- New: `tests/floor3d.test.ts` and `tests/interior.test.ts`. The total is 162/162 passing, `tsc` is clean, and `next build` passes. three.js ships only in lazy chunks; first-load JS is 121-124 kB on the three pages.
- There is no ESLint config in the project, so lint was not run.

### Verification
- **HTTP**, with temporary sessions that were deleted afterwards:
  - Floor-plan save persisted shape and position.
  - A draft didn't reach diners; publish did.
  - Partner B's save touched only B's row.
  - A window with no wall, more than 300 objects, unknown features and a customer calling the save action were all rejected.
  - Features showed on the diner page.
  - All test data was removed afterwards.
- **Headless Chrome** (puppeteer-core in the scratchpad, SwiftShader WebGL), at 1366 px and 390 px, in 2D and 3D:
  - No console errors and no horizontal overflow.
  - Diner hover card and click-to-select worked.
  - A partner 3D drag moved a table.
  - Designer add, drag, rotate, undo, redo, Add Window and Door, floor change, 3D and Preview all worked.

### Issues found and fixed during the check
- drei `<Html>` labels raced with React's dev double-mount and left labels blank, with an "unmount a root" console error. Labels moved to one DOM overlay synced each frame (`LabelSync`).
- The designer showed "Unsaved changes" on first load of a never-saved starter room.
- Designer 2D table names were unreadable on light floors; they now have an outline.
- The portrait-phone 3D camera cut off the side walls; it now fits the room's width to the horizontal field of view.
- Similar restaurant ids produced near-identical starter rooms; each finish now uses its own hash.
- Chairs on 10+ seat rectangular tables spilled into the next cell; cell size and chair scaling were fixed.

### Open items
- Pendant lights look as if they sit on the floor from the default high camera, because there is no ceiling cue.
- New objects are placed near the room centre and can overlap tables until moved.
- `npm audit` reported 13 vulnerabilities after installing the 3D packages; not checked whether they are new.
- The production build was not re-run after the final fixes from the check (typecheck and tests pass).
- The dev server is stopped.

## Session 7 - 2026-12-20: "Running late" and online payment (Razorpay)

### Requests
1. Suggest a new feature (caveman voice, unslop lens). Suggested "Running late"; the owner said yes.
2. Add a payment option after booking.

### Decisions (made with the project owner)
| Topic | Decision | Reason |
|---|---|---|
| Payment gateway | Razorpay in test mode, called over its REST API with `fetch` (no SDK) | Real checkout (UPI, cards, netbanking) for the demo; switching to live keys is all a launch needs; the project avoids new dependencies |
| What is paid | A per-guest deposit set by each restaurant, plus the pre-order total | Owner chose "both" |
| Scope | Payments moved into scope; `PRODUCT.md` updated | It previously listed payments and refunds as out of scope |

### What was built

**Running late**
- Schema: `Reservation.lateByMin` (default 0) and `Reservation.lateReportedAt`.
- `src/lib/logic/lateness.ts`: the rules.
  - Diners can report a delay from 60 min before the booking until 15 min after the expected arrival, in steps of 10, 20, 30 or 45 min (45 at most).
  - The booked time never moves. The table hold (`endAt`) is extended by the delay.
- `reportRunningLate` in `src/lib/services/reservations.ts`, run under the restaurant lock and in a transaction:
  - Re-checks overlaps for the longer hold (rule 1) and the closing time.
  - Moves the party to another free table if theirs is taken, or refuses with the time of the next booking.
  - Shifts pre-order serving tasks that are still `PENDING` (targets, suggestions and overrides). Courses already cooking stay where they are.
  - Notifies the partner and logs `RESERVATION_LATE`.
- `canMarkNoShow` now waits for the reported arrival time; the service and `ReservationActions` both use it.
- UI:
  - `src/components/RunningLate.tsx`: the diner card with delay buttons and the time strip (a brass tick marks the expected arrival).
  - The ticket shows "Arriving ~HH:MM".
  - Partner reservation rows show `+20 min · reported 18:42`, and the kitchen ticket shows `Guest +N min`.

**Payment after booking**
- Schema: `Restaurant.depositPerGuest` (default 0, meaning off) and a new `Payment` model.
  - Fields: deposit, pre-order, amount, refunded, status, TEST/LIVE mode, Razorpay order and payment ids, and a note for staff.
- `src/lib/logic/payments.ts`: the money rules.
  - Owed = deposit + active pre-orders. Money paid counts towards the deposit first.
  - A cancelled booking keeps only food already cooking. A no-show keeps the deposit.
  - Refunds are split across payments, newest first.
- `src/lib/razorpay.ts`: create order, fetch, capture and refund calls, and an HMAC signature check using `timingSafeEqual`.
- `src/lib/services/payments.ts`:
  - `startCheckout` creates a Razorpay order for what is due.
  - `confirmCheckout` checks the signature, then fetches the payment and checks its order, amount, currency and that it was captured (capturing it if it was only authorised). It then marks the row paid with a conditional update, notifies the partner and refunds any overpayment.
  - `settlePayments` refunds whatever was paid beyond what is still owed. If a refund fails, it records why and tells the diner and the partner.
- `settlePayments` is called after a reservation is cancelled, a no-show is recorded, a pre-order is cancelled, or a booking is modified.
- UI:
  - `src/components/PaymentCard.tsx` and `PayButton.tsx` on the booking page show the breakdown, the Pay button, the receipts, and a test-mode note.
  - The message after booking points to the payment.
  - Partner settings has a "Deposit per guest (₹)" field, and reservation rows show "Paid ₹X" or "Deposit due ₹X".
- `next.config.mjs` (CSP):
  - `script-src` allows checkout.razorpay.com.
  - `frame-src` allows api.razorpay.com and checkout.razorpay.com.
  - `connect-src` allows api.razorpay.com and lumberjack.razorpay.com.
  - `Permissions-Policy` allows `payment` for the page itself and api.razorpay.com.
- `.env.example`: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`. With no keys, the card says to pay at the restaurant.
- `prisma format` realigned whitespace across `schema.prisma`.

### Tests
- New: `tests/running-late.test.ts` (6) and `tests/payments.test.ts` (10). The total is 185/185 passing and `tsc` is clean.
- Schema pushed to `dev.db` with `prisma db push`. Only new columns and a new table; no data changed.

### Verification
All on copies of `dev.db` in the scratchpad; the real database was not touched.
- **Running late:**
  - A 20:30–22:00 booking reported +20: the hold ran to 22:20 and the pre-order course moved 20 min.
  - +60 was refused.
  - Back to 0 restored 22:00.
  - The partner notification text was correct.
- **Payment**, with Razorpay faked through a stubbed `fetch` (no keys exist yet). Setup: ₹200 per guest, party of 2, ₹189 pre-order:
  - ₹589 was due.
  - A forged signature was refused, the real one was accepted, and a second checkout was refused because nothing was due.
  - Cancelling the pre-order refunded ₹189, and cancelling the booking refunded ₹400.
  - The gateway calls matched: order 58900 paise, fetch, refunds of 18900 and 40000 paise.

### Open items
- No Razorpay keys in `.env` yet, so no real test-mode payment has been made. Not checked in a browser.
- There is no webhook. A diner who closes the tab after paying but before the page confirms is not marked paid; the money is in Razorpay and has to be reconciled from its dashboard.
- Unpaid deposits are shown to staff but never auto-cancel the booking.
- Every restaurant's `depositPerGuest` is 0 in `dev.db` and in the seed, so a partner has to set it in Settings.
- The "on-time arrivals" analytics stat for Running late was not built.
- The table-taken, no-free-table path of `reportRunningLate` was not exercised end to end.
- The production build was not run this session.
- The dev server is stopped.

---

## Session 8 - 2026-12-21 to 2026-12-22: redesign, QR check-in, Supabase and Vercel

Summarised from the commit messages.

### What was built
- **Repository and design** (`dc9f150`, `407a6b1`): first commit, with the Warm Cream + Terracotta theme. A "Table confirmed" preloader plays once per browser session.
- **QR check-in and QA fixes** (`7a35fd2`):
  - QR booking passes, and a partner scanner with explicit check-in.
  - UI upgrade across home, explore, restaurant, dashboard and partner pages.
  - Fixes to payment recovery, rescheduled pre-orders, waitlist offers, impossible dates and double submissions.
  - Tighter rate limits on login, sign-up and the assistant. Surplus deals are capped at 5 portions per customer.
  - The deposit rate is fixed on each reservation when it is booked.
- **SQLite to Supabase PostgreSQL** (`6c3276d`):
  - Migrations replace `prisma db push`. A database constraint refuses overlapping table bookings, and row level security is on for every table.
  - Locks and rate limits moved into the database, so they hold across server instances.
  - The data was copied with a one-time, verified script after a backup. Database tests use a throwaway local PostgreSQL.
- **Vercel**: the site runs at https://smartdine-three.vercel.app and deploys from `main`.
- **Demo accounts** (`1adbadf`): removed from the login page, and their passwords changed in the live database. The passwords in the README are the seed defaults and do not work there.

---

## Session 9 - 2026-12-22: partner onboarding and business verification

### Requests
1. Add partner onboarding and business verification, from a written brief.
2. Keep the 6 listed restaurants, skip SMS, and apply the new process to new restaurants.
3. Deploy it, then make it work without Gmail.

### Decisions (made with the project owner)
| Topic | Decision | Reason |
|---|---|---|
| Existing restaurants | The 6 approved ones stay listed without the badge until they apply and are approved | Owner asked to keep them; the brief forbids verifying them automatically |
| Mobile numbers | Not verified; shown as "Not verified by SMS" | Owner chose to skip SMS; the brief forbids simulated codes |
| Email code | Required only when SMTP is configured. Without it the address stays "Not verified" and administrators are told to call before approving | Owner does not want to set up Gmail |
| Identity documents | Aadhaar is not asked for, and applicants are told not to upload it | Brief: no unnecessary identity documents |
| Expiring documents | Reminders only, no automatic suspension | An administrator should make that decision |

### What was built
**Database** (`prisma/migrations/20261222120000_partner_verification`, additive only)
- New tables: `PartnerApplication`, `PartnerDocument`, `VerificationEvent`, `ContactCode`, `RestaurantPhoto`, all with row level security.
- New columns: `User.emailVerifiedAt`, `Restaurant.verifiedAt`, `Restaurant.listedBeforeVerification`, and a `DRAFT` restaurant status.
- The database refuses a badge on an unapproved restaurant, and refuses to edit or delete history events.

**Restaurants**
- `/register/partner`, then `/partner/onboarding`: contact, restaurant details (map, hours, photos), documents and review. Progress is saved and can be finished later.
- `/partner/verification`: status, timeline, documents and the reviewer's reasons.
- Until approval a restaurant can prepare tables and menus only. Listing, bookings, payments and QR check-in are refused on the server.

**Administrators**
- `/admin/verification`: search, filters, document viewer, possible duplicates and history.
- Actions: approve, request information, reject, suspend, revoke. A reinstated restaurant goes back to review, never straight to verified.

**Diners**
- The SmartDine Verified badge on cards, restaurant pages and reservations, with a note that it is not a government certification or a food guarantee.

**Files and upkeep**
- Documents are in a private Supabase bucket. Links last 60 seconds and are given only to the applicant and administrators. Uploads are checked by content, images are re-encoded, and PDFs with scripts or passwords are refused (4 MB limit).
- `/api/cron/verification` runs daily: expiry reminders at 30, 7 and 0 days, and deletion of old files.
- Draft `/partner-terms` and `/privacy` pages. ESLint added (`npm run lint`).

### Issues found and fixed
- **Links and form redirects stalled at random in production builds**, on older pages too. With the two route-level `loading.tsx` files removed, 178 of 178 repeated clicks and submissions worked. Do not add them back without repeating that check on a production build.
- After a form redirect the content is missing for about one frame (12 to 27 ms on a quiet server, up to 171 ms on a busy one). It always came back, so it was left alone.
- Restaurant addresses showed the area after the PIN code.

### Tests and verification
- 279 of 279 tests pass, types are clean, the production build passes, and lint has 0 errors (1 older warning in `Floor3D.tsx`).
- The whole process, from sign-up to approval and suspension, passed in a browser on a local copy, with email on and with email off.
- Real Supabase Storage was checked with a throwaway file: the link worked, expired, and the file could not be opened without one.
- The migration was rehearsed locally first. After running it on the live database, records were compared with a fresh backup: nothing missing or changed.

### Deployment
- `ea52236` (the feature) and `2659576` (applying without an email code) are live.
- Added in Vercel, Production only: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, and the `SMTP_` settings except the password, so email is off.

### Open items
- No application has been submitted on the live site yet.
- The partner terms and privacy pages are drafts and need a proper review.
- Uploaded files are not virus-scanned.
- With email off, updates appear only inside the app.
- Biryani Junction is still pending and has to apply.

---

## Session 10 - 2026-12-22: date and time fields on phones

### Requests
1. Fix the Date and Time fields overlapping and leaving their card on the Autopilot page, and audit the other forms for the same problem.
2. Run the production build, push to GitHub for the Vercel redeploy, and check the live site.

### Cause
iOS Safari gives native date and time inputs their own width and ignores `width: 100%` until their appearance is reset. Several shared form grids also used plain `1fr` columns, which cannot shrink below their content.

### What was changed
- **All forms** (`src/app/globals.css`):
  - Date and time inputs have their native appearance reset. The native pickers are kept.
  - Inputs, selects and textareas have `min-width: 0`, `max-width: 100%` and `box-sizing: border-box`.
  - `.form-grid` and the phone layout of `.search-grid` use `minmax(0, 1fr)`. So does the cost and rating row in the restaurant filters. The same change to `.pt-edit .form-grid` in `partner.css` has no visible effect, as no page uses that class now.
- **Autopilot**: Date and Time are side by side with a 16px gap from 390px, and stacked below that. Inputs in a row stay level when a label wraps.
- **Partner reservations** (`src/app/partner/partner.css`): the row action menu opens inside the screen on phones.

### Issues found and fixed during the check
- At 375px the last digit of the year was cut off beside Chrome's calendar icon, so the stacking point is 390px and not lower.
- Date and time inputs were 2px taller than the other fields in Chrome.
- The row action menu on partner reservations opened about 75px off the left edge. This was an older bug.

### Tests and verification
- 279 of 279 tests pass, types are clean, the production build passes, and lint has 0 errors (the same older warning in `Floor3D.tsx`).
- 48 page visits as guest, customer, partner and administrator, at 320, 360, 375, 390 and 430px, on a temporary local database: no form field overflowed. Run in Chrome with phone emulation and in Playwright WebKit.
- In Chrome the date and time pickers open, and the Autopilot form submits the chosen values.
- Live site, in Chrome with phone emulation at 320, 375, 390 and 430px: no overflow on Autopilot, the home page search or the restaurant filters.

### Deployment
- `a57b43f` is live, deployed from `main`.

### Open items
- Not checked on a real iPhone. Playwright's WebKit on Windows has no date or time inputs, so the iOS part is untested.
- Not opened in the audit, but using the same shared styles: kitchen start times, editing an existing deal, the pre-order serving time and document expiry dates.

---

## Session 11 - 2026-12-23: bug check and six fixes

### Requests
1. Check the app for bugs.
2. Fix six of the seven found, with tests. The seventh (payments) waits, as Razorpay is in test mode.
3. Commit, push to `qr-checkin-and-qa` and open a pull request into `main`.

### Issues found and fixed
All six were reproduced on a throwaway local database first. The existing 279 tests did not cover them.
- **Missed allergies** (`src/lib/logic/prefsParse.ts`): without Gemini, "allergic to peanuts and shellfish" kept only peanut, and "nut allergy" recorded nothing. Whole lists are now read, "nuts" means peanuts and tree nuts, and "seafood" means fish and shellfish. Unclear phrases lean towards avoiding the food.
- **Bookings after midnight** (`availability.ts`, `reservations.ts`, `BookingWidget.tsx`): a restaurant open 18:00-02:00 offered 12:00, 12:30 and 1:00 am but refused them. They can now be booked and are marked "(next day)". Moving a booking, delay reports, pre-order serving times and kitchen start times use the same rule.
- **Two pre-orders on one booking** (`orders.ts`): a group order could be added to a booking that already had a pre-order. It is now refused and the group stays open.
- **Paused restaurants in Autopilot** (`services/autopilot.ts`): they were recommended although booking them failed. They are now listed as excluded, with the reason.
- **Restaurant page error** (`restaurants/[id]/page.tsx`): an impossible date in a link, such as `?date=2027-01-45`, gave a 500 error. The page now opens on today.
- **Meal times** (`whenWhere.ts`): without Gemini, "dinner at 9" and "tonight at 7" were both read as 8 pm. The meal now decides between morning and evening.

### Tests and verification
- 36 new tests. 315 of 315 pass, types are clean, the production build passes, and lint has 0 errors (the same older warning in `Floor3D.tsx`).
- On the built app with a throwaway database, the restaurant page opened with impossible dates, and the booking form carried the next day's date for a 00:30 slot.
- The screens were not clicked through in a browser. Razorpay, email and file uploads were not tested.
- The live database was not touched. There is no migration and no new environment variable.

### Deployment
- `1afde71` was pushed to `qr-checkin-and-qa`, and went live through `main` in session 12.
- The pull request could not be opened from here, because the GitHub CLI is not signed in on this computer.

### Open items
- **Before live Razorpay keys**: a payment finished after the browser closes is only noticed when the diner presses Pay again or the booking changes. If it is paid just after cancelling, no refund starts. This needs a Razorpay webhook. Found by reading the code, not reproduced.
- Just after midnight, the restaurant page does not show the remaining slots of the service that began the evening before.
- Without Gemini, allergies outside the app's nine allergens, such as mustard, are ignored without a warning.

## Session 12 - 2026-12-23: automatic carousels, button loaders and Autopilot example text

### Requests
1. Remove the pause button from the home hero, make the carousel automatic, add button loaders and remove the eyebrow text.
2. Make the Popular cuisines row move by itself (first 3 seconds, then 1.5 seconds for both carousels).
3. Make the example text in the Autopilot box visible, and move it so all of it can be read.
4. Push each change to `main`.

### What changed
- **Home hero** (`HomeBanner.tsx`): no pause button. Slides change every 1.5 seconds, also with the mouse over them.
- **Popular cuisines** (`CuisineRail.tsx`, new): moves one dish every 1.5 seconds. The row is repeated so it loops, because all 8 cuisines fit on a wide screen. It rests for about 3 seconds after someone scrolls it by hand.
- **Button loaders** (`SubmitButton.tsx`, `LinkSpinner.tsx`, new): submit buttons and the hero links show a spinner while they work. Buttons that send data also lock. The menu on/off switches and sign out have no spinner.
- **Eyebrow text**: small labels above headings removed from Deals, Autopilot and the dashboard. On the reservation page the booking status moved below the restaurant name.
- **Autopilot example text** (`autopilot/page.tsx`, `globals.css`): darker, and it slides to its end and back when it does not fit the box.
- Both carousels wait while the tab is hidden or keyboard focus is inside. They do not move on devices set to reduce motion, where the Autopilot example sits under its box instead.

### Tests and verification
- 315 of 315 tests pass, types are clean, the production build passes, and lint has 0 errors (the same older warning in `Floor3D.tsx`). No new automated tests were added.
- Checked in Chrome on a local build with a throwaway database: carousel timing and looping, the spinners on a hero link, "Find tables" and "Sign in", and the Autopilot text at phone and desktop sizes.
- The changed dashboard and reservation pages, and the Autopilot results, were not opened in a browser.

### Deployment
- Live on Vercel from `main`: `36557d1`, `6af1752`, `d2c9d00` and `7ec885f`. The session 11 fixes went live with the first one.
- The carousels and the Autopilot text were checked on the live site. The spinners were not.
- No migration and no new environment variable.

### Open items
- The hero may be too fast to read at 1.5 seconds. About 4 seconds was suggested.
- The open items from session 11 still stand.

## Session 13 - 2026-12-23: loading spinners on the remaining buttons

### Requests
1. Add button loaders.
2. Commit, push and deploy the change.

### What changed
- **Links styled as buttons** (`ButtonLink.tsx`, new): 70 links, such as "Reserve table", "View details" and "Next", show a spinner over their label while the page loads. Use `ButtonLink` for any new link with the `btn` class.
- **Header search, sign out and the partner menu switches** now use `SubmitButton`, so they show a spinner and lock while they work. This closes the gap noted in session 12.
- **Interior designer**: only the pressed button spins. Publish says "Publishing…" while it works.

### Issues found and fixed during the check
- The first version made "Reserve table" wider while loading, so the restaurant card cut it off. The spinner now covers the label and the button keeps its size.

### Tests and verification
- 315 of 315 tests pass, types are clean, the production build passes, and lint has 0 errors (the same older warning in `Floor3D.tsx`). No new automated tests were added.
- Checked in a headless browser on a local build, which read the live database: the spinner on "Reserve table", the partner sign-up link, the header search and "Find tables".
- Sign out, the menu switches and the interior designer buttons were not clicked, because they need a login.

### Deployment
- `e2e5fd0` is live on Vercel from `main`. The live site serves the new styles, and the home, restaurants, login and deals pages load. The spinners were not clicked on the live site.
- No migration and no new environment variable.

### Open items
- On the local build, opening a restaurant from "Reserve table" took about 6 to 7 seconds. The cause was not looked into, and that page was not timed on the live site.
- The open items from sessions 11 and 12 still stand.


## Session 14 - 2026-12-25: slower page, late-night slots, unlisted allergies and hero speed

### Request
Fix the open items from sessions 11 to 13, except the Razorpay webhook.

### What changed
- **Restaurant page speed** (`restaurants/[id]/page.tsx`): the main query loaded its parts one after another, and each query costs about 1 second from this computer to the Frankfurt database. The parts now load side by side, and three duplicate lookups are gone.
- **Late-night slots** (`availability.ts`, `reservations.ts`, `BookingWidget.tsx`): just after midnight, the remaining slots of the evening before are listed for today, everywhere slots are shown. The "Walk in now?" card also counts that service as open.
- **Unlisted allergies** (`prefsParse.ts`, `allergens.ts`, `autopilot/page.tsx`): "allergic to mustard" is now recognised, with or without Gemini. Autopilot leaves out dishes that name the food or have no ingredient list, and warns that it cannot fully check. The form has a new "Other allergies" field.
- **Home hero** (`HomeBanner.tsx`): 4 seconds per slide. Popular cuisines stays at 1.5 seconds.

### Tests and verification
- 21 new tests. 336 of 336 pass, types are clean, the production build passes, and lint has 0 errors (the same older warning in `Floor3D.tsx`).
- On a local build reading the live database, the restaurant page took about 4 seconds once warm (session 13 noted 6 to 7). The live site, before this change, took 0.6 to 1.5 seconds.
- Late-night slots and the Autopilot warning were checked on a local build with a throwaway database. The late-night case used opening hours that run past the current time, not a real midnight.
- Not checked: the hero timing in a browser, Autopilot with Gemini on, and a booking made by clicking a late-night slot.

### Deployment
- `ff75800` is live on Vercel from `main`. The home, restaurants, restaurant, deals, login and Autopilot pages load. The restaurant page took about 0.5 to 0.7 seconds in four of five loads, and 1.8 in the fifth.
- No migration and no new environment variable.

### Open items
- The Razorpay webhook from session 11 is still needed before live keys.
- "Other allergies" is not saved in the diner's profile, so it must be entered for each Autopilot search.


## Session 15 - 2026-12-25: "Running late" card on phones

### Request
Fix the overflow and the grey overlay in the "Running late" section of the reservation page, check the rest of the page, and deploy.

### Issues found and fixed
All were reproduced first, on a throwaway database.
- **Grey overlay**: the timeline bar used the class `slot`, so it also got the booking page's global `.slot` button style and grew from 4px to 44px. Its classes are now prefixed (`late-strip-fill`, `late-strip-tick`).
- **Delay buttons outside the card** (320 to 430px, and 1024px): now 2 x 2, and one row only when the card has room. The gap is 12px and the height 44px.
- **Timeline data**: it always covered one hour. It now runs from the booked time to the real end of the table hold, filled up to the expected arrival.
- **Pre-order table** ran out of its card at 320px. Long dish names now wrap.
- **Assistant button** floated over the controls. On this page an "Ask SmartDine AI" button at the end replaces it.
- **Bottom navigation**: the footer and focused fields keep clear of it. The "Replace it" link has a 44px touch area.

### Tests and verification
- 336 of 336 tests pass, types are clean, the production build passes, and lint has 0 errors (the same older warning in `Floor3D.tsx`). No new automated tests.
- Measured in headless Chrome at 320, 375, 390, 430, 768, 1024 and 1280px, on four booking states and the reservations list. Tapping "+30 min" at 375px updated the arrival and the hold.
- Not tested on a real iPhone, a real Android phone or in WhatsApp's browser.
- Only styles and markup changed. No migration and no new environment variable.


## Session 16 - 2026-12-27: Explore map, directions and partner map pins

### Request
Add a 3D map with restaurant discovery, directions and partner-managed locations (pasted brief).

### What changed
- **Explore map** (`/map`, `components/map/`): MapLibre with OpenFreeMap's Liberty style, a 2D/3D switch, search, filters and a restaurant card with live free tables. Desktop has a side panel, phones a bottom sheet. Linked from the header, bottom navigation, footer and restaurant page.
- **Pins** (`logic/geo.ts`): no listed restaurant has coordinates yet. Those show an outlined pin (dashed until session 17) at the centre of their area, marked as approximate. Area centres come from OpenStreetMap.
- **Directions** (`api/directions`, `services/directions.ts`): openrouteservice through our server, with limits per visitor and for the whole app. The start point is not stored. Without `ORS_API_KEY` the map offers Google Maps.
- **Partner settings**: a "Map location" card. `services/location.ts` only updates the owner's restaurant.
- **Database**: migration `20261227090000_restaurant_location` adds nullable `latitude` and `longitude`, with a range check.
- **Security headers**: OpenFreeMap allowed in `connect-src`, a `worker-src`, and geolocation for our own pages.
- The privacy page draft now covers maps and location.

### Tests and verification
- 16 new tests, 352 of 352 pass. Types are clean, the production build passes, lint has 0 errors (the same older warning in `Floor3D.tsx`).
- Checked in headless Chrome at 390 and 1280px on a production build with a throwaway database: pins, filters, 2D/3D, allowed and denied location, a start point picked on the map, a booking made from a map slot, saving a partner pin, and the map service being down.
- Real driving and walking routes were checked on the live site once the key was added. Not tested: a real phone.

### Deployment
- The migration was run on the live database, then the change was pushed to `main`, which Vercel deploys. `ORS_API_KEY` is set in Vercel, so routes are drawn on the map. Without a key, "Get directions" opens Google Maps.
- Afterwards, long routes on phones were made to fit above the bottom sheet.

### Open items
- Each restaurant has to set its exact pin. `ORS_API_KEY` is not in the local `.env`.
- The partner location picker still uses Leaflet.

## Session 17 - 2026-12-27: Explore map polish

### Request
Run `/unslop`. It was applied to the Explore map, in polish mode: same theme, fonts, layout and features.

### What changed
- **Map colours** (`components/map/mapStyle.ts`, new): the Liberty style is recoloured to cream land, muted green water, terracotta roads and clay 3D buildings.
- **Pins**: the logo's cloche. Solid means an exact location, outlined means the area only.
- **Panel**: small text cut to 12, 14 and 16px, spacing on the 4px grid, shorter route notes with the credits kept, a drawn star in the list.
- **Motion**: the location dot no longer pulses, and the phone sheet slides with a transform instead of animating its height.
- **Fixed**: opening a restaurant from a scrolled list started part-way down its card.

### Tests and verification
- 352 of 352 tests pass, types are clean, the production build passes, and lint has 0 errors (the same older warning in `Floor3D.tsx`). No new automated tests.
- Checked in headless Chrome at 390 and 1280px, including keyboard focus inside the sheet. Not tested on a real phone.

### Deployment
- Live since 2026-12-27 (commit `4cc671a`), with no database change. On the live site all 6 pins showed and driving directions worked at phone and desktop size.

### Open items
- The map provider's own shop and transport icons keep their blue and purple. Recolouring them needs a custom icon set.

## Session 18 - 2026-12-27: Start button for trips on the map

### Request
A Start button to begin moving to the restaurant.

### What changed
- **Start** in the route box opens a trip view: time and distance left, the map following the position, "Whole route" / "Follow me", "End trip" and an arrival message.
- Leaving the route asks for a new one after three stray positions, at most every 30 seconds. A poor GPS fix gets more room.
- The position is watched only during a trip, and never stored. The screen is kept on where the browser supports it.
- There are no spoken or written turns; the Google Maps link is there for those.
- Privacy page and `PRODUCT.md` updated. New logic: `routeProgress` and `offRouteLimitM` in `src/lib/logic/geo.ts`.

### Tests and verification
- 4 new tests, 356 of 356 pass. Types are clean, the production build passes, and lint has 0 errors.
- Simulated trips in headless Chrome at 390 and 1280px: progress, new route, failed new route, arrival, ending, blocked location. Not tested on a real phone or a real journey.

### Deployment
- Live since 2026-12-27 (commit `8f8c26f`), with no database change.
- A simulated phone trip on the live site, central Ernakulam to Coastal Catch, went from 23 min and 15 km, to 11 min and 6.8 km about halfway, to the arrival message, without page errors.

### Open items
- Try a trip on a real phone. Browsers stop sending positions when the screen locks or another app is opened.
- Trips end at the centre of the area until each restaurant sets its exact pin.
- The time left comes from the planned route, without live traffic.

## Session 19 - 2026-12-28: map pins, booking emails and the Android app

### Request
1. A more professional icon on the map, and no pin hidden when the map opens on phones.
2. Booking emails to the diner and the administrator, professionally designed with the logo.
3. An Android app.

### What changed
- **Map pins** use the app's fork and knife icon on a simpler pin. The logo had too much detail at that size.
- **Map start view on phones** leaves room for the filters, map buttons, sheet and attribution, so no pin starts underneath them.
- **Booking emails** now also go to every active administrator, without the guest's notes, which can hold health details. All emails share a new layout in `src/lib/emailTemplate.ts`, with the logo attached to the message. Addresses that can never receive mail, such as the demo accounts, are skipped. The privacy page mentions the administrators' copy.
- **SMTP is on in production**, so partner applicants must now confirm an emailed code.
- **Android app** in `android/`: a Trusted Web Activity for the live site, version 1.0.1. The site gained a web manifest, app icons and `/.well-known/assetlinks.json`. The signing key is kept outside the repository.

### Bug fixed
- Android 1.0.0 crashed on start: the manifest did not declare `ManageDataLauncherActivity`, which the browser library enables at every launch. 1.0.0 had been handed over without being run.

### Tests and verification
- 358 of 358 tests pass, types and lint are clean, and the production build passes. Tests can no longer send real mail.
- Pins measured in Chrome at six sizes from 320 to 1280px: none covered. Repeated on the live site at 390 and 320px.
- Gmail accepted two sample emails. No email from a real booking on the live site has been confirmed.
- Android 1.0.1 on an Android 16 emulator: opens full screen, reopens, and opens links to the site.

### Deployment
- Live from `main`: `fd5038b`, `c55349d`, `c9fe03d` and `2a75b5a`. The Android fix is `0c9ccd4`. No database change.

### Open items
- Make a real booking on the live site and check that both emails arrive.
- Try sign-in, location, the QR scanner and a test payment in the app on a real phone.
- The restaurants' owner accounts use demo addresses, so owners get no email yet.
- Changes and cancellations are not emailed.
- Before a Google Play release, add Play's signing fingerprint to `assetlinks.json`.
- Two pins in central Kochi overlap on phones until the map is zoomed in.

## Session 20 - 2026-12-29: typo-tolerant search

### Request
Elasticsearch. Postgres search was agreed instead: no extra server to pay for or keep in sync at this size.

### What changed
- Restaurant search forgives misspellings and also covers available dishes and addresses. Every meaningful word must match somewhere. New service: `src/lib/services/search.ts`.
- **Best match** is a new sort, the default when a query is typed.
- Migration `20261229090000_search_trigram` installs `pg_trgm` and changes no table. Without it, search falls back to plain matching.

### Tests and verification
- 7 new tests, 365 of 365 pass. Types are clean, lint has 0 errors, and the production build passes.
- 14 search pages loaded from a production build against a throwaway seeded database, without server errors.

### Deployment
- Live since 2026-12-29 (commit `0d4a992`). The `pg_trgm` migration was applied to the live database first; no data changed.
- Six live pages checked, all HTTP 200: "biriyani" and "piza" find the right restaurants.

### Open items
- The map, deals and admin searches still use plain matching.

## Session 21 - 2026-12-29: design review, keeping Supabase active, booking fixes

### Request
1. An Impeccable review: critique of the restaurants page, audit of the booking flow, and a `DESIGN.md`.
2. Keep the free Supabase project from being paused, also while the computer is off.
3. Fix the four main findings of the review.

### Design review
- Restaurants page 28 of 40, booking flow 13 of 20. One reviewer did both parts, so the scores are less independent than the method intends.
- All 20 findings are in `.impeccable/reports/2026-12-29-restaurants-and-booking.md`. Git ignores that folder, so the file exists only on this computer.
- `DESIGN.md` records the existing v5 theme. It changes nothing in the app.

### Keeping Supabase active
- `.github/workflows/keep-supabase-active.yml` opens the live restaurant list every 4 hours, which reads the database. It needs no secrets.
- A Windows scheduled task, "SmartDine Supabase keep-alive", does the same from this computer while the user is signed in. Its script and log are in `%LOCALAPPDATA%\SmartDine`, outside the repository.
- The task first hung without logging. It worked after the script moved to `curl.exe` and the task's priority was raised from the low default.
- This lowers the risk of a pause but does not rule it out. Supabase publishes no exact threshold.

### Booking fixes
- **Deposit:** the booking form shows the total and the refund rule before the diner confirms. Until now it appeared only after booking.
- **Phone floor plan:** larger tables and labels, visible seat counts, and a solid blue selected table.
- **Keyboard:** arrow keys move through times and tables, and each group is one Tab stop.
- **Filter sheet:** the page behind it is inert while the sheet is open.
- **Scroll after booking:** the booking page now opens at its top. Next.js 15 scrolls up for links but not for redirects after a form, so diners landed about 2,000px below the ticket. `ScrollOnRedirect.tsx` in the root layout fixes this for every form that leads to another page.
- Files: `BookingWidget.tsx`, `FilterSheet.tsx`, `ScrollOnRedirect.tsx`, `layout.tsx`, `globals.css` and `restaurants/[id]/page.tsx`.
- **Test fix:** one test in `qa-regressions-db.test.ts` failed around midday because two bookings landed on the same table. The app was not at fault.

### Tests and verification
- 365 of 365 tests pass, types are clean, lint has 0 errors, and the production build passes.
- Checked in headless Chrome at 390 and 1280px on a throwaway seeded database: a full booking, arrow keys, Back and Forward at both sizes; the filter sheet at 390px. 44 public, diner, partner and admin pages opened at each size without errors or sideways scrolling.
- Keep-alive: one manual run on GitHub and one run of the Windows task both reached the database. No automatic GitHub run and no restart of the computer has been checked.

### Deployment
- The GitHub workflow is on `main` (commit `c42c454`).
- The booking fixes and `DESIGN.md` are live since 2026-12-29 (commit `d8fb126`). No database change.

### Open items
- React hydration error #418 is rare but real: once in 48 page loads (sign-in page) and once in the filter check, also with enough free memory. The cause is unknown.
- `sharp` was updated to 0.35.6 for security fixes and tested on Windows only. Upload a photo on the live site to confirm it on Vercel.
- `npm audit` still lists 7 vulnerable production packages: `zod`, Next.js with its `postcss`, and Prisma's command-line tools.
- GitHub turns the workflow off after 60 days without repository activity. It can be enabled again in the Actions tab.
- The other findings in the report are still open.

## Session 22 - 2026-12-29: restaurant Pro plan with autopay, splash alignment

### Request
A splash screen with correct alignment, and an in-app plan with autopay. The user chose: restaurants pay, Free plus ₹499 a month, new extras only, and keeping the current splash design.

### What changed
- **Plan & Billing** (`/partner/plan`): Free and Pro, monthly autopay through Razorpay Subscriptions, payment list, and turning autopay off. A paid month always runs to its end.
- **Pro extras:** a Pro badge, and up to three places at the top of the default restaurant list, labelled Featured. Searches and chosen sorts are never affected. Nothing that was free is now paid.
- Billing is in `src/lib/services/plan.ts`, the rules in `src/lib/logic/plan.ts`. Renewals are read from Razorpay when the page opens and by the daily job, so no webhook is needed. Pro has 3 days of grace while a renewal clears.
- A restaurant that is no longer listed stops renewing.
- **Partner terms:** a SmartDine Pro section, version 2026-12-29, linked below the Subscribe button. The privacy page shows the same version. Partners who accepted the older version are not asked again.
- Migration `20261229120000_partner_plan` adds one table and `Restaurant.proUntil`. It changes no existing row.
- **Splash:** centred in the window at every size; it was 7.5px left on desktop and slightly low everywhere. The Android splash and icon were low too. The tick stays as in the logo.

### Tests and verification
- 375 of 375 tests pass, 10 of them new. Types are clean, lint has 0 errors, and the production build passes.
- In Chrome, against a local stand-in for Razorpay: subscribing, a forged response, a payment found after a lost connection, and turning autopay off.
- Not tested: a real Razorpay subscription. The account answers 401 for subscriptions, because the product is not enabled.

### Deployment
- Live since 2026-12-29: the plan and splash (commit `034520f`) and the partner terms (`172f413`). The migration was applied to the live database first; all 7 restaurants were still there afterwards.
- Checked on the live site: the splash is centred at four sizes, the new terms are shown, and public pages load. Plan & Billing was not opened signed in.
- Each push to both branches starts two Vercel builds, and the preview can finish first. Check the live site itself, not only the commit status.

### Open items
- Enable Subscriptions in the Razorpay dashboard, then make a test subscription.
- The Android fixes need a new app release, which needs Java, Gradle and the Android SDK on this computer. Google Play may require its own billing for plans sold inside a Play app: check before publishing there.
- Decide on a refund rule for a month cancelled partway: the terms leave it open and the app refunds nothing automatically. Have the terms reviewed before charging real money.
- The restaurants page logged a browser error once at each size in one local run. The message was not recorded, and it did not return in 30 more loads.

## Session 23 - 2026-12-29 to 2026-12-30: homepage tabs, header search, scheduled jobs check

### What changed
- **Homepage occasion tabs:** with a mouse, the wheel and dragging now move the tabs when they do not all fit. A drag does not choose a tab, and at either end the wheel scrolls the page as usual. Snapping is now for touch only. Files: `smartdine-hero.tsx` and `smartdine-hero.css` (commit `72ef7af`).
- **Header search:** the placeholder fades between restaurants, cuisines, dishes and dining offers every 2.5 seconds. It rests while the field has focus or text, and uses shorter words when the box is narrow. With reduced motion the words still change, without the fade. Files: `HeaderSearchInput.tsx`, `SiteHeader.tsx` and `globals.css` (commit `6f7d599`).

### Scheduled jobs check (2026-12-30)
- **Keep Supabase active** (GitHub Actions, every 4 hours): two automatic runs have now succeeded, the latest on 2026-12-30 at 06:50 IST. GitHub skips some of the 4-hour slots.
- **Daily upkeep** (`/api/cron/verification`, Vercel Cron, 03:30 UTC / 09:00 IST): set in `vercel.json` on `main`. The live address answers 401 without the secret, as intended. This does not show that the scheduled run succeeds.
- No code was changed for this check.

### Deployment
- Both interface changes are on `main`, and Vercel reports the build of `6f7d599` as successful. The new search placeholder was seen on the live site on 2026-12-30.
- Test results for these two commits were not recorded here.

### Open items
- Done 2027-01-01: the daily upkeep run is confirmed. Vercel's scheduler called it at 09:51 IST that day and got 200, so `CRON_SECRET` is right. Earlier days could not be checked, because the Hobby plan keeps request logs for 12 hours. A single subscription that fails to sync still gives 200 and shows only in the response and the runtime logs.

## Session 24 - 2027-01-02: live partner password reset

### Request
The login for Malabar Spice House. The password set when the demo passwords were changed (session 8) was not recorded here, so the owner approved a reset.

### What changed
- New password for `partner@smartdine.local` in the live Supabase database. Only that one account was updated, after checking that it is the partner account that owns Malabar Spice House. No code was changed.
- The password is not written in this file or anywhere else in the repository. The seed password in the README still works only on a freshly seeded local database.

### Verification
- The new password matches the stored hash, and the account is active. Signing in on the live site was not tested.

### Open items
- Sessions that were already open were not ended; they expire within 7 days.
