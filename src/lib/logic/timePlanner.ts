// FR-04 AI Dining Time Planner. Deterministic estimates built from restaurant-provided
// preparation times plus fixed eating-time assumptions (shown to the user as assumptions).

export const EAT_MINUTES: Record<string, number> = {
  BEVERAGE: 5,
  STARTER: 15,
  MAIN: 25,
  DESSERT: 10,
};
export const SETTLE_MINUTES = 5; // seating + bill
export const COURSE_ORDER = ["BEVERAGE", "STARTER", "MAIN", "DESSERT"] as const;

export interface TimedDish {
  id: string;
  name: string;
  course: string;
  prepMinutes: number;
  price: number;
}

/**
 * Estimated minutes at the table for a set of dishes. Courses are served in order; the
 * kitchen prepares the next course while the previous one is eaten. With a pre-order the
 * first course is assumed ready on arrival (kitchen fires it against the reservation time).
 */
export function estimateMealMinutes(dishes: Pick<TimedDish, "course" | "prepMinutes">[], preOrdered = false): number {
  const courses = COURSE_ORDER.filter((c) => dishes.some((d) => d.course === c));
  if (courses.length === 0) return 0;
  let total = SETTLE_MINUTES;
  let prevEat = 0;
  courses.forEach((course, i) => {
    const prep = Math.max(...dishes.filter((d) => d.course === course).map((d) => d.prepMinutes));
    const wait = i === 0 ? (preOrdered ? 0 : prep) : Math.max(0, prep - prevEat);
    const eat = EAT_MINUTES[course] ?? 15;
    total += wait + eat;
    prevEat = eat;
  });
  return total;
}

export interface TimePlan {
  minutes: number;
  fits: TimedDish[];
  tooSlow: TimedDish[];
  suggestedCombo: TimedDish[];
  comboMinutes: number;
}

/** Splits dishes into those that fit the time available on their own and builds a quick combo. */
export function planForTime(dishes: TimedDish[], minutes: number, preOrdered = false): TimePlan {
  const fits: TimedDish[] = [];
  const tooSlow: TimedDish[] = [];
  for (const d of dishes) {
    (estimateMealMinutes([d], preOrdered) <= minutes ? fits : tooSlow).push(d);
  }
  const fastest = (course: string) =>
    fits.filter((d) => d.course === course).sort((a, b) => a.prepMinutes - b.prepMinutes || a.price - b.price)[0];

  const combo: TimedDish[] = [];
  const main = fastest("MAIN");
  if (main) {
    combo.push(main);
    for (const extra of ["STARTER", "DESSERT"]) {
      const d = fastest(extra);
      if (d && estimateMealMinutes([...combo, d], preOrdered) <= minutes) combo.push(d);
    }
  }
  return {
    minutes,
    fits,
    tooSlow,
    suggestedCombo: combo,
    comboMinutes: estimateMealMinutes(combo, preOrdered),
  };
}
