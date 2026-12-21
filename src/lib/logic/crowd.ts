// FR-10 / SRS 4.3 Crowd prediction: a transparent historical-average baseline.
// Seeded data is labelled synthetic; no real predictive accuracy is claimed.

export interface Observation {
  date: Date;
  weekday: number;
  hour: number;
  guests: number;
}

export type CrowdLevel = "QUIET" | "MODERATE" | "BUSY" | "UNKNOWN";
export type Confidence = "LOW" | "MEDIUM" | "HIGH";

export interface HourForecast {
  hour: number;
  expectedGuests: number | null;
  samples: number;
  occupancy: number | null; // 0..1 of seat capacity
  level: CrowdLevel;
  confidence: Confidence;
}

export function confidenceFor(samples: number): Confidence {
  if (samples >= 6) return "HIGH";
  if (samples >= 3) return "MEDIUM";
  return "LOW";
}

export function levelFor(occupancy: number): CrowdLevel {
  if (occupancy < 0.4) return "QUIET";
  if (occupancy < 0.75) return "MODERATE";
  return "BUSY";
}

/** Mean guests for the same weekday and hour across history. */
export function forecastDay(
  observations: Observation[],
  weekday: number,
  hours: number[],
  seatCapacity: number,
): HourForecast[] {
  return hours.map((hour) => {
    const matching = observations.filter((o) => o.weekday === weekday && o.hour === hour);
    if (matching.length === 0 || seatCapacity <= 0) {
      return { hour, expectedGuests: null, samples: matching.length, occupancy: null, level: "UNKNOWN", confidence: "LOW" };
    }
    const mean = matching.reduce((s, o) => s + o.guests, 0) / matching.length;
    const occupancy = Math.min(1, mean / seatCapacity);
    return {
      hour,
      expectedGuests: Math.round(mean),
      samples: matching.length,
      occupancy,
      level: levelFor(occupancy),
      confidence: confidenceFor(matching.length),
    };
  });
}

/**
 * Held-out evaluation of the baseline: train on all but the most recent `holdoutDays`,
 * predict the held-out observations, and report mean absolute error (guests).
 */
export function evaluateBaseline(observations: Observation[], holdoutDays = 14): { mae: number | null; tested: number } {
  if (observations.length === 0) return { mae: null, tested: 0 };
  const latest = Math.max(...observations.map((o) => o.date.getTime()));
  const cutoff = latest - holdoutDays * 86_400_000;
  const train = observations.filter((o) => o.date.getTime() <= cutoff);
  const test = observations.filter((o) => o.date.getTime() > cutoff);
  let errSum = 0;
  let tested = 0;
  for (const t of test) {
    const hist = train.filter((o) => o.weekday === t.weekday && o.hour === t.hour);
    if (hist.length === 0) continue;
    const pred = hist.reduce((s, o) => s + o.guests, 0) / hist.length;
    errSum += Math.abs(pred - t.guests);
    tested += 1;
  }
  return { mae: tested ? Math.round((errSum / tested) * 10) / 10 : null, tested };
}
