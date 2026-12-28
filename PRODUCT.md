# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Mobile-first responsive Next.js app. The SRS recommended Android-first; the owner chose a web app instead. An Android app in `android/` opens the live site full screen.

## Users

Two primary audiences, weighted equally when a design decision has to favour one:

- **Diners** in Kochi, mostly on their phones and often on the go. They are finding a table, planning a meal within a budget, party size and time limit, checking menus against diets and allergies, pre-ordering, dining as a group, or grabbing surplus-food deals.
- **Restaurant partners and staff**, mostly on a desktop or laptop at the counter or in the office. They run the day's reservations, floor plan, queue, kitchen timing and serving sequence, menu and prices, deals, reviews and analytics.

Secondary: **administrators** (desktop) approve partner listings, manage users and roles, and monitor reservations, reports and activity.

## Product Purpose

SmartDine is an AI-assisted restaurant reservation and dining-management system. For diners it brings live table availability, personalised recommendations, allergy-aware menus, pre-orders timed to arrival and group bill splitting into one place. For restaurants it brings table use, kitchen timing, cancellations and surplus food under control.

Success comes in two stages. First, it is a BTech final-year project that has to convince examiners in a demo and viva. After that, the owner intends to take it to real Kochi restaurants. Work should hold up under both: demo-ready now, and honest enough to launch.

## Positioning

The core mechanism is **SmartDine Autopilot**. It turns a budget, a party size, the time available and food preferences into a ranked, bookable meal plan (restaurant, table, slot and dishes, with the total including tax and service). Ranking is deterministic and transparent: budget 25%, availability 25%, wait 20%, food preference 15%, rating 15%. Every score is shown with its reasons.

What sets it apart is honesty about data. Every estimate is labelled with its basis and freshness. AI only interprets free text and explains results; it never invents prices, hours, ingredients, availability or queue positions. Missing allergen data is never treated as safe.

## Operating Context

- Diners: phone browser while deciding where to eat or already on the way. Booking confirmations can be printed or added to a calendar (.ics).
- Partners: desktop during service and admin time, with a reservations day view, drag-and-drop floor plan, kitchen and serving board, queue, menu editor and analytics with CSV export.
- Admins: desktop console with listing approval, users, reservations, reports and activity log.
- Demo setting: run locally (`npm run dev`), opened on a laptop and on phones over the same Wi-Fi, using the seeded demo accounts.

## Capabilities and Constraints

- Stack: Next.js 15 (App Router, server components and actions), React 19, Prisma with PostgreSQL on Supabase, zod. Avoids new dependencies.
- Roles: `CUSTOMER`, `PARTNER`, `ADMIN`, checked on the server. Partner restaurants start `DRAFT`, then `PENDING` once submitted; only `APPROVED` ones are listed or bookable. The SmartDine Verified badge appears only after an administrator approves the documents, and is not a government certification or food guarantee.
- Ten business rules from the SRS are enforced in code (see README): no overlapping table bookings, capacity matches party, server re-check before confirming, labelled estimates, confirmation before group orders and splits, deals that can't oversell, cancellation offers that expire and re-check availability, and AI that doesn't invent operational data.
- AI is optional (Gemini). Every AI feature has a deterministic fallback, and replies say which mode answered.
- Payments: Razorpay (test mode by default) after booking, for a per-guest deposit set by the restaurant plus pre-orders; refunds follow cancellations, no-shows and cancelled pre-orders. Out of scope: POS integration, turn-by-turn instructions (a started trip follows the position along the calculated route, without spoken or written turns), SMS, push notifications (in-app only), real crowd sensing, medical-grade allergy assurance, multi-city scale.
- Times use the server's local timezone. Currency is INR; locale `en-IN`.
- Terminology in use: Autopilot, Dining assistant, surplus deals, group dining, pre-order, slots, covers, partner, floor plan.

## Brand Commitments

- Name: **SmartDine**, with its existing brand mark (`BrandMark` in `src/components/Icon.tsx`).
- Voice, as seen in the existing copy: plain, factual, British/Indian English spelling ("favourites", "personalised"). Claims state their basis ("Ranked by…", "Sorted by rating, adjusted for…"), and no figure is presented as live unless it is.

## Evidence on Hand

- Seeded demo data (`prisma/seed.ts`): 6+ fictional Kochi restaurants, menus, 90 days of booking history (about 1,300 reservations, pre-orders and reviews), and 8 weeks of **synthetic** crowd history. All of it is fictional and labelled as such in the footer.
- Photography: local Unsplash images in `public/images/` (credits in `docs/IMAGE_CREDITS.md`).
- Specs and history: `docs/SmartDine_SRS.md`, `docs/IMPROVEMENT_PLAN.md`, `docs/WORK_HISTORY.md`, `docs/TEST_CHECKLIST.md`.
- There are no real customers, testimonials, partner restaurants, press or usage metrics yet. Do not fabricate any. Reviews shown in the app come from seed data.

## Product Principles

1. **Show the basis.** Every recommendation, score and estimate explains where it came from and how fresh it is.
2. **Safety over convenience.** Unknown allergen data, unconfirmed availability or an unconfirmed group order never pass as safe or done.
3. **Both sides of the table.** Diner and partner experiences are equal products; neither is an afterthought to the other.
4. **Demo-true, launch-ready.** Everything shown in a demo should work for real, with no faked flows, and should survive a move to real restaurants.
5. **Works without AI.** AI adds understanding and explanation; the product stays fully usable on its deterministic fallback.

## Accessibility & Inclusion

Existing commitments to keep: skip link, visible focus rings, `aria-current` navigation, radio-group semantics for slots and tables, labelled forms, colour never the only signal for status, `prefers-reduced-motion` respected, and print styles for booking confirmations. The SRS asks for accessible controls; no formal WCAG level has been set.
