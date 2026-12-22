# SmartDine test checklist

Automated: `npm test` covers availability/overlap, capacity matching, allergen edge cases, Autopilot exclusions,
ranking and totals, bill-split arithmetic, serving transitions, time planner, crowd baseline and evaluation, queue
matching, free-text parsing and assistant intents.

Manual (run after `npm run db:reset`; status: [ ] not yet run):

## Auth and roles (SRS 10)
- [ ] Customer, partner and admin can sign in; wrong password shows an error.
- [ ] Customer opening `/partner` or `/admin` is redirected with "no access".
- [ ] Partner opening `/admin` is redirected.
- [ ] Admin suspends a user, who can no longer sign in, and whose existing session ends.

## Partner onboarding and approval
- [ ] With SMTP set, register at `/register/partner`: a wrong email code is refused, the real one is accepted.
- [ ] Without SMTP: no code is asked for, the application can be submitted, and the admin sees "Not verified".
- [ ] Save a half-finished form, sign out and in: the draft is still there.
- [ ] Upload a document, submit: status Pending verification, not in `/restaurants`, booking disabled, editing locked.
- [ ] A diner and a signed-out visitor cannot open `/documents/[id]`.
- [ ] Admin requests information with a reason; partner replaces the file and submits again.
- [ ] Admin approves: partner gets a notification; restaurant appears with the Verified badge and is bookable.
- [ ] A restaurant listed before verification has no badge.
- [ ] Admin suspends: restaurant disappears from listings; direct URL shows 404 to diners.
- [ ] `partner2@` (pending) cannot publish deals.

## Reservations and tables
- [ ] Book a slot for 3: smallest fitting table assigned (4-seater, not 8).
- [ ] Party larger than the biggest table: warning, no slots.
- [ ] Two browsers booking the last table for the same slot: second gets "No table ... is free".
- [ ] Modify time/party; cancel; changes blocked inside the cutoff window.
- [ ] Partner marks Seat, then Complete; customer can now review.

## Autopilot
- [ ] Budget ₹2000, 2 guests, 90 min: ranked plans with score bars and reasons.
- [ ] Budget ₹300 for 4: plans excluded as over budget (see "excluded" list).
- [ ] Allergy peanut: no dish containing peanut; dishes without allergen data are never suggested.
- [ ] 30 minutes available: slow restaurants are excluded or meals shortened.
- [ ] Free text "vegan, not spicy, for 3 under 1500": fields are updated and the "We understood" banner appears.
- [ ] Edit quantities, confirm: reservation and pre-order created with source "autopilot".

## Food customisation
- [ ] Profile allergies/dislikes reflected as badges on menus.
- [ ] Dish without ingredients shows "Allergen data not provided".
- [ ] Partner marks an ingredient list complete: badge changes.

## Group dining
- [ ] Customer opens group `FRDAY7`; split preview shows equal vs item columns that each sum to the total.
- [ ] Sign in as `meera@`, open `/groups?code=FRDAY7`, submit choices.
- [ ] Organizer confirms with the checkbox against a reservation; members are notified; split finalised.

## Queue and cancellation recovery
- [ ] Customer cancels tomorrow 19:30 Malabar booking: rahul@ (waiting, prefers 19:30) gets an offer.
- [ ] rahul@ accepts: reservation with source "recovery"; partner notified.
- [ ] Let an offer expire (set offer window to 2 min in partner settings): next compatible customer is offered.
- [ ] Staff "Table ready" notifies the customer; "Seated" closes the entry.

## Pre-order and serving
- [ ] Pre-order from reservation page; kitchen shows suggested starts = serve time minus prep.
- [ ] Staff override start time; advance PENDING, PREPARING, READY, SERVED; order becomes SERVED.
- [ ] Customer cannot cancel the pre-order once the kitchen has started.

## Surplus deals
- [ ] Claim more than remaining: error; claim exactly remaining: deal shows sold out.
- [ ] Deal with past pickup end: not claimable.
- [ ] Publish without the safety checkbox: rejected.

## Assistant and AI
- [ ] No API key: assistant shows "Fallback mode" and lists retrieved facts.
- [ ] Ask about a dish price: answer matches the menu.
- [ ] With a key: answer summarises facts and "Data used" lists the sources.
- [ ] Invalid key: still answers via fallback (no crash).

## Mobile layout
- [ ] 360 px width: bottom nav visible, tables scroll horizontally, forms stack in one column.
