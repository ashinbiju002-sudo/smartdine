# SmartDine: platform upgrade (December 2026)

This document records the audit, the plan and the design decisions behind the premium redesign and
the new intelligent features. The stack is unchanged (Next.js 15 App Router, React 19, Prisma 6 +
SQLite, zod, bcryptjs, vitest); **no new npm dependencies** were added.

## 1. Audit findings (before)

| Area | Finding | Resolution |
| --- | --- | --- |
| Double booking | Availability checked and written in one transaction, but SQLite transactions from two requests could both pass the check. | Keyed in-process lock per restaurant (`src/lib/lock.ts`) around a re-check-then-write transaction; write conflicts (`SQLITE_BUSY`/P2034) return a friendly "try again". Verified by a 10-way parallel booking test. |
| Duplicate booking | A diner could hold two overlapping reservations. | Rejected in `createReservation` with a message naming the existing booking. |
| Status races | Status changes used `update`, so concurrent changes overwrote each other. | Conditional `updateMany` (`where: { status: current }`) for reservations, restaurants and reports. |
| Open redirect | `next`/`back` parameters were used as-is. | `safePath()` rejects absolute, protocol-relative and control-char paths. |
| Brute force | No sign-in throttling; timing revealed whether an email existed. | 5 failures per email and 25 per IP per 15 min; a real dummy bcrypt hash is compared for unknown emails. |
| Headers | No CSP or framing protection. | CSP, `X-Frame-Options: DENY`, nosniff, Referrer-Policy, Permissions-Policy, HSTS in production (`next.config.mjs`). |
| Sessions | Expired sessions were never deleted; role changes kept old sessions alive. | Cleanup on sign-in and lookup; role change, suspension and password change end sessions. |
| Admin actions | `update` on a bad id produced a 500; no audit trail; no role management. | Safe lookups, an `ActivityLog` model, a role-change action with last-admin and owner guards. |
| Missing UI | Many backend capabilities had no screens (reservation history, partner reservations, analytics, reviews, admin monitoring). | All built; see section 4. |

## 2. Design system

* **Palette:** warm ivory surfaces (`--bg #faf7f2`), charcoal ink (`#1d1a17`), a single terracotta "ember" accent
  (`#c2512b`, darker `#9a3d1d` for text on tints), brass for ratings, deep forest/night for the footer. Flat colour,
  no decorative gradients (only a photo scrim for legibility).
* **Type:** serif display headings (Palatino stack), Segoe UI for interface text; tabular numbers in tables and KPIs.
* **Components:** cards, stat/KPI tiles, badges with status dots, tabs, segmented controls, toasts, skeletons, a
  ticket-style confirmation, an image card (`RestaurantCard`), a floor plan, and a dashboard shell
  (`DashShell`) shared by diners, partners and admins.
* **Icons:** hand-written SVG set (`src/components/Icon.tsx`), no icon font.
* **Imagery:** local Unsplash photos (`docs/IMAGE_CREDITS.md`), with a lettered fallback when a listing has none.
* **Motion:** short page-enter and reveal transitions, disabled under `prefers-reduced-motion`.
* **Accessibility:** skip link, visible focus rings, `aria-current` navigation, radio-group semantics for slots and
  tables, labelled forms, colour never the only signal (icons and text accompany status colours), print styles for the
  booking confirmation.

### Charts (`src/components/charts.tsx`)

Dependency-free SVG charts following the dataviz conventions: single series in ember (`#c2512b`), second series blue
(`#257de0`, validated for colour-vision deficiency, ΔE 26.5), sequential blue ramp for the heatmap, bars ≤24 px with
rounded data ends, 2 px lines, hairline grid, direct labels only on the maximum and latest value, hover tooltips, and
a "View as table" disclosure on every chart. No dual axes.

## 3. Intelligent features: algorithms, not guesses

Every estimate shown to users carries an `Estimate` label stating its basis.

| Feature | Method | Data used |
| --- | --- | --- |
| Restaurant recommendations | Transparent weighted score: taste 30%, diet fit 20%, quality 20% (Bayesian-smoothed rating), budget 10%, popularity 10%, availability today 10%. Cold-start users get quality/popularity weights. Each pick lists the factors that scored ≥ 0.55. | Visits, favourites, reviews, diet/allergy settings, menus, 30-day bookings, today's free tables. |
| Dish recommendations | Only dishes the allergen engine marks SUITABLE; score = 55% order popularity + 30% course weighting + 15% ordered-before. | Real pre-order history. |
| Smart table allocation | Smallest table that fits; ties broken by least stranded idle time (gaps shorter than one turn), then the closest neighbouring booking. Packs bookings and keeps large tables free. | Bookings on each table. |
| Walk-in wait | Next time a fitting table frees up (`nextFreeAt`). | Current bookings. |
| Queue wait | Rule-based: position × turn time ÷ fitting tables; staff estimates shown with their age. | Queue + tables. |
| Peak hours / outlook | Weekday × hour covers over 8 weeks; next-7-day outlook = booked so far + 8-week weekday average. | Reservations. |
| Busy-times chart | Historical weekday/hour average with sample counts, confidence and a back-test error. Demo history is flagged synthetic. | Crowd observations. |
| Alternatives when full | Similarity = 55% cuisine overlap (Jaccard) + 25% same area + 20% price closeness, restricted to places with a real free table near the requested time. | Listings + live availability. |
| Cancellation & waitlist | Released slots are offered to compatible waitlisted diners with a time-limited offer (existing recovery service, now under the booking lock). | Queue + reservations. |

## 4. Modules delivered

* **Public:** homepage (hero search, cuisines, recommendations, featured, trending, deals, real reviews, partner
  promo); restaurant search with filters, sorting, availability for the chosen date/time/party, favourites and compare;
  restaurant page with slot picker plus an interactive floor plan, dish recommendations, menu by category with allergen
  flags, busy times, walk-in wait, queue, reviews with owner replies and alternatives when full.
* **Customer:** dashboard overview, reservation history with tabs/search/cancel/book again, booking confirmation
  ticket with reference, print and `.ics` calendar file, pre-order suggestions, favourites, notifications with
  filters and per-type settings, profile with password change.
* **Partner:** reservations by day (search, status tabs, seat/no-show/complete/cancel, regulars and allergy cues),
  drag-and-drop floor editor with areas, table editing, menu bulk price change, customers (CRM), analytics
  (daily/weekly/monthly KPIs vs. previous period, revenue, covers, peak-hour heatmap, 7-day outlook, top dishes,
  booking sources, CSV export), reviews with public replies, availability controls (pause/resume with a diner message),
  cover photo.
* **Admin:** platform KPIs and charts, restaurant approval/suspension with required reasons, users and roles (RBAC
  guards), reservation monitoring, reports, activity/audit log with security filter, CSV report.

## 5. Data model changes (additive only)

`Favorite`, `ActivityLog`; `Restaurant.imageUrl/acceptingBookings/pauseNote`; `RestaurantTable.zone/posX/posY`;
`Review.reply/repliedAt`; `User.mutedNotifications`; extra `Order` indexes. Applied with `prisma db push`; no data
loss. The seed adds 90 days of deterministic history (about 1,300 past bookings, pre-orders, reviews with replies,
200 occasional diners) so analytics and recommendations have real data to work on.

## 6. Verification

* `tsc --noEmit` clean; vitest suites for availability, allergens, autopilot, crowd, queue, serving, split, prefs,
  intent, the new allocation/recommendation/analytics logic and the safe-redirect helpers.
* Route crawl of every page per role (guest, customer, partner, pending partner, admin): all 200/redirect, no server
  errors.
* Headless-browser end-to-end run: protected-page redirect, wrong password, sign-in return, booking through the floor
  plan, confirmation ticket, calendar download, favourite persistence, cancellation, sign-out.
* Concurrency test: 10 simultaneous bookings for 2 suitable tables gave exactly 2 bookings on distinct tables; a
  duplicate by the same diner was refused.
* Desktop (1280 px) and mobile (390 px) screenshots of every new page: no horizontal overflow, no console errors.
