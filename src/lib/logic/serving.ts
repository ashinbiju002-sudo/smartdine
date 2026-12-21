// FR-09 / SRS 4.4 Smart Serving Sequence: deterministic scheduling from restaurant prep
// estimates, target serving time and course order. Staff can override any suggested start.

import { COURSE_ORDER, EAT_MINUTES } from "./timePlanner";
import { addMinutes } from "./time";

export interface ServingInput {
  course: string;
  prepMinutes: number;
  name: string;
  quantity: number;
}

export interface ServingStep {
  course: string;
  label: string;
  prepMinutes: number;
  targetServeAt: Date;
  suggestedStartAt: Date;
}

/** One step per course present, served in order; each next course follows the previous one's eating time. */
export function buildServingPlan(items: ServingInput[], firstServeAt: Date): ServingStep[] {
  const steps: ServingStep[] = [];
  let serveAt = firstServeAt;
  for (const course of COURSE_ORDER) {
    const inCourse = items.filter((i) => i.course === course);
    if (inCourse.length === 0) continue;
    const prep = Math.max(...inCourse.map((i) => i.prepMinutes));
    steps.push({
      course,
      label: inCourse.map((i) => (i.quantity > 1 ? `${i.quantity} x ${i.name}` : i.name)).join(", "),
      prepMinutes: prep,
      targetServeAt: serveAt,
      suggestedStartAt: addMinutes(serveAt, -prep),
    });
    serveAt = addMinutes(serveAt, EAT_MINUTES[course] ?? 15);
  }
  return steps;
}

export const SERVING_STATUSES = ["PENDING", "PREPARING", "READY", "SERVED"] as const;
export type ServingStatus = (typeof SERVING_STATUSES)[number];

const NEXT: Record<ServingStatus, ServingStatus | null> = {
  PENDING: "PREPARING",
  PREPARING: "READY",
  READY: "SERVED",
  SERVED: null,
};

export function nextServingStatus(status: string): ServingStatus | null {
  return (NEXT as Record<string, ServingStatus | null>)[status] ?? null;
}

export function canTransition(from: string, to: string): boolean {
  return nextServingStatus(from) === to;
}
