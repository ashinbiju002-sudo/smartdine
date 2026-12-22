# SmartDine upgrade progress

This file tracks the "premium upgrade" brief from 2026-12-21. It lets work continue across Claude Code sessions.

## Status (2026-12-22)

- **Done:** UI upgrade phases 1 to 9 (phase 8 skipped by agreement), QR check-in, QA and security pass, deal cap, locked deposits.
- **Last checks:** production build and type-check pass; 226 of 226 automated tests; 20 of 20 browser checks of the QR flow. There is no lint setup.
- **Not tested yet:** a complete payment through Razorpay's checkout window; a group booking's QR pass.
- **Before going live:** set `QR_SECRET` and live Razorpay keys on the server, and move the in-memory rate limits to shared storage if there is more than one server.
- **After pulling on another machine:** run `npm install` and `npx prisma db push`, and set `QR_SECRET` in `.env`. For a database that already has bookings, back it up first, then copy each restaurant's `depositPerGuest` onto its reservations (the new column starts at 0).

## Agreed scope for the UI upgrade (2026-12-21)

- **Theme:** keep the current Warm Cream + Terracotta theme (primary `#C85A32`; Bebas Neue, Plus Jakarta Sans, DM Sans). The brief's palette (`#A84424`, ivory, olive, gold) and fonts (Playfair Display, Inter, Manrope) were **not** adopted.
- **Scope:** UI, visual and responsive improvements only, done page by page with the Impeccable skill. Business logic, flows, APIs and the database schema stay unchanged.
- **Small fixes allowed:**
  - Hide the Next.js dev indicator.
  - Show no match % to diners who have no preference data.
- **Out of scope** unless the owner asks again: the brief's new features. These include the smart waitlist, per-restaurant 3D customisation, the AI table recommender, the Autopilot upgrade, new dashboards, the dining mood selector and the crowd indicator.

## Phase 1: audit (done)

- **Stack:** Next.js 15 App Router, React 19, Prisma with SQLite, zod, Gemini (optional), Razorpay (test mode), and three.js / react-three-fiber for 3D. There is no CLAUDE.md; PRODUCT.md is the source of truth.
- **Already present:** most features in the brief. These include Autopilot with a deterministic fallback, the dining assistant, deals that cannot oversell, compare, groups, running late, 2D/3D floor plans with an interior designer, partner and admin consoles, and payments.
- **"3D View disabled":** the toggle is disabled only when the browser has no WebGL. It already has a tooltip and falls back to 2D. Not a bug.
- **"100% match for signed-out users":** the match badge was already hidden for guests. However, the reason line "100% of the menu suits your preferences" still appeared for guests and for diners with no settings. Fixed (see below).

## Phase 2: homepage (done)

### Done
- `next.config.mjs`:
  - Added `devIndicators: false`.
  - Added `*.trycloudflare.com` to `allowedDevOrigins`. Without it, Next blocked `/_next/*` requests on the shared tunnel link, so the page could not load its JS.
- Recommendations:
  - `rankRestaurants` takes an option `hasDietPrefs`. The diet reason is shown only when the diner has set diet preferences. Ranking scores are unchanged.
  - `recommendRestaurants` returns `personalised`, which is true only when the diner has history or preferences. The homepage and dashboard show the match % only when it is true.
  - New test in `tests/smart-features.test.ts`.
- Homepage booking panel:
  - Added a **Location** field (`area`, already supported by `/restaurants`).
  - The grid is 3×2 from 860 to 1179px and one row from 1180px. Previously, fields were cut off at 1024px.
- Header search:
  - On the homepage it hides while the booking panel is on screen, and fades in after the visitor scrolls past it.
  - Implemented in `src/components/HeaderSearchReveal.tsx` and the `html.sd-booking-visible` CSS rule.
- Hero carousel:
  - Slides hand off instead of crossfading, so two headlines never overlap.
  - On phones the dish cluster is smaller, so the booking panel starts near the fold.
  - The booking tabs no longer wrap.
- Preloader: shortened to about 1.45 s in total (see `src/components/Preloader.tsx`).

### Verified
- `tsc --noEmit` is clean and `vitest` passes 186/186.
- Screenshots were checked at 1440, 1024 and 390px, and the browser console is clean locally and through the tunnel.

### Remaining homepage ideas (not started)
- Several AI entry points compete: the hero CTA "Ask SmartDine AI", the floating FAB and the nav "Assistant".

## Phase 3: Explore restaurants (done)

### Done
- **Mobile filters:** below 900px the filters collapse behind a "Filters" button that shows the number of active filters. The button opens a bottom sheet with a backdrop, Escape and close button, focus handling, scroll lock and a pinned "Show restaurants" button.
  - Implemented in `src/components/FilterSheet.tsx`.
  - Without JS, a `<noscript>` style shows the filters inline.
  - Desktop keeps the sticky sidebar.
- **Sort chips:** on mobile they form one swipeable row instead of three wrapped rows.
- **Filter fields:** Date now has its own row, with Time and Guests side by side. Previously the time field was clipped on desktop ("20:").
- **Card meta:** wraps between items, never inside "148 reviews".
- **Search choices kept:** cards on Explore now pass the chosen `date` and `time` to the restaurant page (new optional prop `query` on `RestaurantCard`). The page already read them, and the booking widget preselects them.
- **"Top rated" explained:** a one-line note says it weighs each rating by how many diners gave it. Without it, 4.5 (212 reviews) ranking above 4.6 (74 reviews) looks like a bug.
- **Global fix:** `.page-enter` used `animation-fill-mode: both`. Chrome then kept a held transform on every page's content, which trapped any `position: fixed` overlay inside it. It now uses `backwards`; the look is the same.

### Verified
- Sorts were checked against database values:
  - Price low→high: 220, 350, 400, 450, 750, 850.
  - Price high→low is the reverse.
  - Top rated follows the Bayesian ranking.
- `tsc` is clean, `vitest` passes 186/186, and the console is clean.
- Screenshots were checked at 1440 and 390, with the sheet open and closed.

### Not done (would need logic changes)
- These brief filters are missing because the data model doesn't have them: indoor/outdoor, window seating, parking, occasion.

## Phase 4: restaurant details (done)

### Done
- **Mobile sticky booking bar:** shows the restaurant name, price per person and area, plus a "Book a table" button that jumps to `#book`.
  - It appears only while neither the hero nor the booking section is on screen, and only below 900px. It sits above the bottom navigation and hides the AI button while shown.
  - It is rendered only when the restaurant is bookable.
  - Implemented in `src/components/StickyBookBar.tsx`.
- **"Good to know":** in the sidebar it is now a compact list with one row per fact. The 2×2 tiles squeezed labels onto 3–4 lines.
- **Cancellation copy:** "60 min / free cancellation until" now reads "Up to 60 min before / free cancellation". The meaning is the same.
- **"Diners' favourites":** the veg/non-veg mark stays beside the dish name when the name wraps.
- The booking flow, availability, payments and queue are untouched.

### Verified
- `tsc` is clean, `vitest` passes 186/186, and the console is clean.
- A DOM probe confirmed that the bar is hidden over the booking section and shown mid-menu.

### Not done
- The brief asked for a right-hand sticky reservation card. The booking widget includes the floor plan and needs the wide column, so moving it would mean a large restructure. The sidebar keeps walk-in, queue, info and time planner.

## Phase 5: floor plan visuals (done, diner 2D plan)
- Status is shown in words, not just colour. Tables that aren't free show "Reserved", "Occupied", "Too small" or "Not in service" instead of the seat count. The seat count stays in the tooltip and screen-reader label.
- Status text stays visible on phones, where the seat count is hidden.
- Status borders are stronger on dark interior floors (dashed for reserved). Red "Reserved" on a red-brown floor was hard to see.
- Not changed: the 3D renderer and the partner editor (outside UI-only scope). The selected colour stays blue rather than the brief's terracotta, because terracotta disappears on terracotta or red floors.

## Phase 6: AI pages (done)
- Autopilot `.ap-meta` labels ("No restrictions", "match score", "Rule-based") moved from monospace to the body font. Monospace stays only for amounts, ranks and codes.
- The Autopilot bill table uses fixed layout. On phones the "1×" column took about 70px and squeezed dish names; it now takes 36px (68px with the quantity input). The "Suggested meal" header wraps cleanly.
- The Assistant page was checked at 1440 and 390; no defects found.
- Note: running an Autopilot plan calls Gemini for the concierge text. In dev a Gemini 503 ("high demand") shows as a Next "1 Issue" toast. The app retries and falls back, so this is not a UI bug.

## Phase 7: dashboards (done)
- **Customer dashboard:** "Where to eat next" moved from the narrow column to a full-width row, so 3 picks no longer leave one card alone on its own row. Its eyebrow label was removed.
- **Eyebrow labels:** removed from `PageHeader` across 11 pages ("Explore", "My dining", "Admin console"); they repeated the active nav, sidebar or breadcrumb. The `eyebrow` prop is gone. Eyebrows that carry information ("Booking confirmed" status, "Your next table") stay. "Try instead" on the restaurant page was removed because it repeated its heading.
- **Partner and admin:** overview, reservations and restaurants pages were checked at 1440, and the partner overview at 390, while signed in as the seed demo accounts. No defects found; these pages were already consistent.

## Phase 8: advanced features (skipped by agreement)
- New features are out of the UI-only scope.

## Phase 9: responsive and QA sweep (done)
- Checked 9 public pages for horizontal overflow at 320, 375, 768 and 1920.
- **Fixed:** `.sr-only` now pins `left:0; top:0`. On Autopilot an `sr-only` `<legend>` sat off the right edge, which widened the page on every device. On phones that also pushed the bottom nav's "Sign in" off screen.
- **Fixed:** at ≤360px the hero carousel arrows are hidden (they were clipped); the dots still switch slides.
- **Accepted:** login and register use a full-bleed `100vw` layout. The 8px scrollbar overhang is clipped by `overflow-x: clip`.
- The browser console is clean on all public pages at 390.

## Remaining ideas (not started)
- Explore filters for indoor/outdoor, window, parking and occasion would need new data.
- The brief's new features (waitlist, 3D customisation, table recommender, Autopilot upgrade, mood selector, crowd indicator).

## Unslop polish: homepage (2026-12-22)

Polish mode (light slop). Theme, fonts, layout and imagery kept.
- Hero slide 1 headline is now "Kochi's tables, live". The sub line reads "Real availability from every partner restaurant. Book, pre-order and pay the deposit in one go."
- Removed the radial orange glow behind the hero dishes (`.hb::before`).
- Floating assistant button: the sparkles icon is now a chat icon.
- Headings are now weight 600 instead of 700/800, with less negative tracking (`h1`, `h2`, `.t-*`, section heads, card names, promo, occasion band).
- Occasion band:
  - The heading is one colour, and the collapsed word spaces are fixed.
  - The secondary action is a text link next to the primary button instead of a second button stacked below it.
  - The three stats sit in one row with their figures aligned.
- "More ways to dine" is now a divided row instead of three equal cards, with no hover lift.
- The empty deals state is a compact single line.
- Trimmed the cuisine rail's bottom padding.
- Not changed: the "Demo Customer" seed review name, which is data.

## QR check-in (2026-12-22)

New feature, approved by the owner. Backup taken first: `prisma/backups/dev-before-qr-checkin-20261222.db`.

- **Lifecycle:** `CONFIRMED` → `CHECKED_IN` → `SEATED` → `COMPLETED`. Statuses that hold a table live in `src/lib/logic/status.ts`; every overlap check must use `ACTIVE_STATUSES`.
- **Token:** `SD1.` + HMAC-SHA256(`QR_SECRET`, nonce). Only the nonce and the token's SHA-256 are stored. `QR_SECRET` (32+ characters) is required in every environment; without it the pass asks guests to give their booking reference.
- **Deposit rule:** an unpaid deposit holds the QR back, unless the server has no Razorpay keys. Then the QR is issued and the balance shows as due at the restaurant.
- **Code:** rules in `src/lib/logic/checkin.ts`, passes in `src/lib/services/qrPass.ts`, staff side in `src/lib/services/checkin.ts`, scanner at `/partner/scan`.
- **Camera:** only `/partner/scan` sends `Permissions-Policy: camera=(self)`, so links to it are full page loads.
- **Tests:** `tests/checkin.test.ts` (rules) and `tests/checkin-db.test.ts` (real services on a throwaway database).
- **Limits:** dishes have no photos in the data model; staff are the owner login; the lookup limit is in memory; there is no ESLint setup.

## Partner top bar on phones (2026-12-22)

- The unlabelled Open/Closed dot is hidden on phones; the status is in the menu.
- The unread count sits beside the bell instead of on top of it, and the notification panel fits the screen.

## QA and security pass (2026-12-22)

- **Fixed:** impossible dates rolled into the next month; pre-orders did not move with a rescheduled booking; double taps created duplicate queue entries, skipped kitchen steps or crashed group joins; waitlist offers skipped the normal booking rules; payments captured late or after the browser closed were not recorded; decimal deal prices crashed.
- **Hardened:** login attempts are counted before the password check; IP limits use the last `X-Forwarded-For` entry (`src/lib/clientIp.ts`); sign-up and assistant requests are limited.
- **Dependencies:** Next.js 15.5.31, Nodemailer 10. Do not run `npm audit fix`: it downgrades the Prisma CLI below `@prisma/client`.
- **Tests:** `tests/qa-regressions-db.test.ts`.

## Deal cap and locked deposits (2026-12-22)

- One customer can hold at most 5 portions of a deal across all claims (`MAX_PER_CUSTOMER` in `src/lib/services/deals.ts`).
- `Reservation.depositPerGuest` is copied from the restaurant when the booking is made. Payment code must read it from the reservation, never from the restaurant. Any new code that creates reservations must set it.
- Backup taken first: `prisma/backups/dev-before-deposit-lock-20261222.db`.
