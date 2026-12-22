// Reservation lifecycle: CONFIRMED -> CHECKED_IN -> SEATED -> COMPLETED, or CANCELLED / NO_SHOW.

/** Statuses that hold a table. Every availability and overlap check must use this list. */
export const ACTIVE_STATUSES = ["CONFIRMED", "CHECKED_IN", "SEATED"];

/** The guest is in the restaurant, whatever the booked end time says. */
export const ON_SITE_STATUSES = ["CHECKED_IN", "SEATED"];
