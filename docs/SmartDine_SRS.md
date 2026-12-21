# SmartDine: Software Requirements Specification (v1.0)

AI-driven smart restaurant reservation and dining management system. BTech/BE final-year project.
Source: `SmartDine_SRS_and_Claude_Prompt.pdf` (Part I). Planning baseline: 4-5 day individual MVP.

> Implementation note: this repository implements the SRS as a mobile-first **Next.js web app** with a local SQLite
> database, as chosen by the project owner. That differs from the Android-first recommendation in section 6.

## 1. Introduction
**Overview.** Customers reserve tables, pre-order food, compare restaurants and reduce waiting. The main feature,
**SmartDine Autopilot**, recommends restaurants, tables and meals from budget, guest count, available time and food preferences.

**Problem.** Diners juggle availability, waits, group preferences and ordering; restaurants juggle table utilisation,
order timing, kitchen coordination, cancellations and surplus food.

**Objectives.** Personalised discovery/reservation/meal planning; time-aware recommendations and virtual queues; group
dining, customisation and bill splitting; coordinated serving sequence; crowd estimates and cancellation management;
surplus-food offers; an AI assistant grounded in actual restaurant data.

## 2. Roles
- **Customer.** Profile and preferences; search and compare; Autopilot (review and confirm); reserve, pre-order, queue;
  group sessions and bill split; spice, diet, allergies and dislikes; serving status, notifications, cancellation offers, surplus deals.
- **Restaurant partner/staff.** Register for admin review; profile, menu, prices, hours, tables, capacity;
  reservations, queue, pre-orders; ingredients/allergens/customisations; prep/serving statuses; crowd estimates,
  cancellations, surplus deals.
- **Administrator.** Approve/reject/suspend partners; manage accounts, categories, settings; monitor listings,
  reservations, reports, complaints, activity.

## 3. Functional requirements
- **FR-01 Auth & profiles.** Registration/login, role-based access, partner onboarding with admin approval, protected management functions.
- **FR-02 Discovery & comparison.** Browse and search; compare price, rating, menu suitability, wait and availability; filter by cuisine, location, budget and diet; show the freshness and source of estimates, and never claim live data that has no integration.
- **FR-03 Autopilot.** Collect budget, guests, time, location, dining time and preferences; recommend restaurants, slots and meals; estimate the total from current prices including taxes and charges, stating assumptions; show wait and duration only when the data supports them; allow edits; require confirmation.
- **FR-04 Dining time planner.** 15/30/45/60+ minute choices; recommend dishes using restaurant prep estimates; label estimates.
- **FR-05 Reservations & tables.** Slots and capacities; create/view/modify/cancel per policy; match capacity to party; prevent overlaps on the backend; record statuses and notify.
- **FR-06 Virtual queue.** Join; position and estimated wait; notify when ready; labelled rule-based estimate if no prediction.
- **FR-07 Group dining.** Session plus invite code/link; members submit choices; consolidated view; equal or item-based split; confirmation before submitting.
- **FR-08 Food customisation.** Spice, diet, allergies, dislikes; filter/flag via restaurant ingredient data; warn to confirm severe allergies with staff; **missing allergen data is never safe**.
- **FR-09 Pre-order & serving sequence.** Pre-order with a reservation; staff update prep states; starter, main and dessert sequence; timing from target serve time and prep; staff can override.
- **FR-10 Crowd prediction.** By time slot from history; show confidence and limitations; with sparse data use a transparent baseline or labelled synthetic data; no accuracy claims without evaluation.
- **FR-11 Surplus deals.** Quantity, price, pickup window, expiry; claim; unavailable when exhausted or expired; staff confirm food safety.
- **FR-12 Cancellation recovery.** Release the slot; find compatible waiting customers (party size, preferred time, queue order); offer for a response window; re-check atomically before assigning; notify both sides.
- **FR-13 AI assistant.** Answer questions from controlled retrieval of current data; explain recommendations; never fabricate prices, hours, ingredients, availability or queue positions; fallback when AI is unavailable.
- **FR-14 Dashboards & notifications.** Customer, restaurant and admin dashboards; booking, queue, order, cancellation and deal notifications.

## 4. AI and optimisation
- **4.1 Autopilot.** AI may interpret free text and explain results. Eligibility, pricing, availability and ranking are computed from application data.
- **4.2 Weights.** Budget 25%, availability 25%, wait 20%, food preference 15%, rating 15%. Normalise factors. Exclude hard-constraint failures (unavailable slots, known allergy conflicts). Explain the reasons.
- **4.3 Crowd.** Baseline, or a small model only if there is enough data. Evaluate on held-out data. With synthetic data, make no performance claims.
- **4.4 Serving sequence.** Deterministic scheduling from prep durations, target time and course order. Staff can edit.
- **4.5 Assistant.** Retrieve through controlled backend functions. The model summarises but must not invent operational data.

## 5. Non-functional requirements
Performance (efficient queries, pagination, loading states, non-blocking AI); security and privacy (secure auth, RBAC,
protected contact details, server validation, secret management); reliability (no duplicate reservations or deal
overselling; atomic allocation and offers); usability (Android-first layouts, clear flows, accessible controls);
AI safety (validated structured outputs, labelled estimates, grounding, fallback); maintainability (modular code, data contracts, migrations, testable logic).

## 6. Architecture (recommended)
Client, then authenticated backend/API, then relational DB/storage, then AI adapter. The LLM is called only from the server. Notifications use FCM or in-app polling. Maps are optional. A responsive web dashboard is acceptable for partner and admin.

## 7. Core data model
users, restaurants, restaurant_tables, menu_categories, menu_items, menu_item_ingredients, reservations,
waitlist_entries, orders, order_items, group_sessions, group_members, serving_tasks, crowd_observations,
surplus_deals, deal_claims, cancellation_offers, reviews, notifications, ai_interactions.

## 8. Key workflows
- **Customer Autopilot.** Enter budget, guests and time, then preferences and location. Generate a plan, review it, confirm, reserve and optionally pre-order. Track it, then complete the visit and review.
- **Restaurant partner.** Register and get admin approval. Set up tables, menu and prep estimates. Manage reservations and the queue, receive pre-orders, update serving status, publish deals and review the dashboard.
- **Group dining.** The organizer creates a group and shares the code. Members join and submit choices, which are consolidated. The organizer confirms, then the split is calculated.
- **Cancellation recovery.** A cancellation releases the slot. The system checks the waitlist and sends an offer. The customer accepts before expiry, availability is re-checked, the table is assigned, and both sides are notified.

## 9. Scope
- **Must-have.** Auth, restaurant/menu data, reservations, availability, basic Autopilot plan, comparison, food preferences, customer and restaurant dashboards.
- **Should-have.** Group dining, pre-order, virtual queue, cancellation recovery, serving sequence.
- **Stretch.** Crowd prediction from history, surplus deals, advanced assistant, intelligent scheduling.
- **Excluded.** Real payments and refunds, POS integration, guaranteed live crowd sensing, training large models, medical-grade allergy assurance, multi-city commercial scale.

## 10. Acceptance
A customer can submit constraints, receive a data-grounded plan, compare restaurants and complete a reservation.
Staff can manage menu and table availability and reservation status. The system enforces role permissions and prevents conflicting table bookings.

## 12. Future enhancements
Real-data crowd forecasting; POS, inventory and payments; advanced group settlement; dynamic kitchen capacity;
multi-branch real-time sync; food-waste analytics; multilingual voice assistant.
