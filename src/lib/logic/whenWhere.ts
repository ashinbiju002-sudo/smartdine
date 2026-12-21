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

  const t = /\b(?:at|around|by|@|for)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/.exec(q) ?? /\b(?:at|around|by)\s+(\d{1,2})[:.](\d{2})\b/.exec(q);
  if (t) {
    let h = Number(t[1]);
    const m = Number(t[2] ?? 0);
    const ap = t[3];
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h <= 23 && m <= 59) out.time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  } else if (/\b(lunch)\b/.test(q)) out.time = "13:00";
  else if (/\b(dinner|tonight)\b/.test(q)) out.time = "20:00";
  else if (/\bbreakfast\b/.test(q)) out.time = "09:00";

  return out;
}
