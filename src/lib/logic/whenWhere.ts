// Autopilot free text: area, day and time of the meal ("in Fort Kochi around 8pm tomorrow").
// Rule-based so it also works without AI; the AI result, when valid, takes precedence.

export interface WhenWhere {
  area?: string; // exactly as stored in the database
  dayOffset?: number; // 0 = today, 1 = tomorrow ...
  time?: string; // HH:MM, 24h
}

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function parseWhenWhere(text: string, areas: string[], now: Date = new Date()): WhenWhere {
  const q = text.toLowerCase();
  const out: WhenWhere = {};

  const area = areas.find((a) => q.includes(a.toLowerCase()));
  if (area) out.area = area;

  if (/\bday after tomorrow\b/.test(q)) out.dayOffset = 2;
  else if (/\btomorrow\b/.test(q)) out.dayOffset = 1;
  else if (/\b(today|tonight|now)\b/.test(q)) out.dayOffset = 0;
  else {
    const day = DAYS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(q));
    if (day >= 0) out.dayOffset = (day - now.getDay() + 7) % 7 || 7;
  }

  const lunch = /\blunch\b/.test(q);
  const evening = /\b(dinner|tonight|evening|night)\b/.test(q);
  const breakfast = /\bbreakfast\b/.test(q);
  const set = (h: number, m: number) => {
    if (h <= 23 && m <= 59) out.time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  };
  /** The meal says which half of the day a bare "9" is in; null when the hour does not suit the meal. */
  const byMeal = (h: number): number | null => {
    if (lunch) return h === 11 || h === 12 ? h : h >= 1 && h <= 4 ? h + 12 : null;
    if (evening) return h >= 5 && h <= 11 ? h + 12 : null;
    return breakfast && h >= 5 && h <= 11 ? h : null;
  };

  const ampm = /\b(?:at|around|by|@|for)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/.exec(q);
  const clock = /\b(?:at|around|by)\s+(\d{1,2})[:.](\d{2})\b/.exec(q);
  const bare = /\b(?:at|around|by)\s+(\d{1,2})\b(?![:.]\d|\s*(?:people|persons|guests|pax|friends|of us|stars?|min|hour|hr|rs|rupees|%))/.exec(q);
  const bareHour = bare ? byMeal(Number(bare[1])) : null;
  if (ampm) {
    let h = Number(ampm[1]);
    if (ampm[3] === "pm" && h < 12) h += 12;
    if (ampm[3] === "am" && h === 12) h = 0;
    set(h, Number(ampm[2] ?? 0));
  } else if (clock) set(byMeal(Number(clock[1])) ?? Number(clock[1]), Number(clock[2]));
  else if (bareHour != null) set(bareHour, 0);
  else if (lunch) out.time = "13:00";
  else if (/\b(dinner|tonight)\b/.test(q)) out.time = "20:00";
  else if (breakfast) out.time = "09:00";

  return out;
}
