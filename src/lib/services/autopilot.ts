// Loads Autopilot candidates from the database and runs the deterministic ranking.
// Optional AI (Gemini) interprets free text into structured preferences (validated with zod)
// and writes a short, grounded comparison of the ranked plans. Ranking itself stays deterministic.

import { z } from "zod";
import { prisma } from "../db";
import { aiChat, aiJsonResult, describeAiError } from "../ai";
import { ALLERGENS, splitList } from "../logic/allergens";
import { rankCandidates, SLOT_SEARCH_WINDOW_MIN, type AutopilotInput, type AutopilotResult, type Candidate, type Exclusion } from "../logic/autopilot";
import { parseFreeText, KNOWN_CUISINES, type ParsedPrefs } from "../logic/prefsParse";
import { parseWhenWhere, type WhenWhere } from "../logic/whenWhere";
import { fmtDateTime, fmtTime, inr } from "../format";
import { findSlotNear } from "./reservations";
import { toDish } from "./menu";

export async function runAutopilot(input: AutopilotInput): Promise<AutopilotResult> {
  const restaurants = await prisma.restaurant.findMany({
    where: { status: "APPROVED" },
    include: { tables: true, menuItems: { include: { ingredients: true } } },
  });
  const candidates: Candidate[] = [];
  const paused: Exclusion[] = [];
  for (const r of restaurants) {
    if (!r.acceptingBookings) {
      paused.push({ restaurantId: r.id, name: r.name, reason: "Online bookings are paused" });
      continue;
    }
    candidates.push({
      restaurant: {
        id: r.id,
        name: r.name,
        area: r.area,
        cuisines: splitList(r.cuisines),
        rating: r.rating,
        ratingCount: r.ratingCount,
        taxRate: r.taxRate,
        serviceRate: r.serviceRate,
        diningMinutes: r.diningMinutes,
        walkInWaitMin: r.walkInWaitMin,
        walkInWaitAt: r.walkInWaitAt,
      },
      dishes: r.menuItems.map(toDish),
      slot: await findSlotNear(r, input.startAt, input.guests, SLOT_SEARCH_WINDOW_MIN),
    });
  }
  const ranked = rankCandidates(input, candidates);
  return { ...ranked, excluded: [...ranked.excluded, ...paused] };
}

const aiPrefsSchema = z.object({
  budget: z.number().int().min(100).max(200000).nullable(),
  guests: z.number().int().min(1).max(20).nullable(),
  minutes: z.number().int().min(15).max(300).nullable(),
  dietType: z.enum(["ANY", "VEGETARIAN", "VEGAN"]).nullable(),
  spiceMax: z.number().int().min(0).max(4).nullable(),
  allergies: z.array(z.enum(ALLERGENS)),
  dislikes: z.array(z.string().min(1).max(30)).max(10),
  cuisines: z.array(z.string()).max(5),
  area: z.string().nullable().optional(),
  dayOffset: z.number().int().min(0).max(14).nullable().optional(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
});

const buildJsonSchema = (areas: string[]) => ({
  type: "object",
  additionalProperties: false,
  required: ["budget", "guests", "minutes", "dietType", "spiceMax", "allergies", "dislikes", "cuisines", "area", "dayOffset", "time"],
  properties: {
    area: { type: ["string", "null"], enum: [...areas, null], description: "Area of Kochi, only if the message names one" },
    dayOffset: { type: ["integer", "null"], description: "Days from today: 0 today/tonight, 1 tomorrow; null if not stated" },
    time: { type: ["string", "null"], description: "Requested dining time as HH:MM 24-hour, e.g. 20:00 for 8pm; null if not stated" },
    budget: { type: ["integer", "null"], description: "Total budget in INR for the whole party" },
    guests: { type: ["integer", "null"] },
    minutes: { type: ["integer", "null"], description: "Minutes available for the meal" },
    dietType: { type: ["string", "null"], enum: ["ANY", "VEGETARIAN", "VEGAN", null] },
    spiceMax: { type: ["integer", "null"], description: "0 none, 1 mild, 2 medium, 3 spicy, 4 very spicy" },
    allergies: { type: "array", items: { type: "string", enum: [...ALLERGENS] } },
    dislikes: { type: "array", items: { type: "string" } },
    cuisines: { type: "array", items: { type: "string", enum: KNOWN_CUISINES } },
  },
});

export interface Interpretation {
  parsed: ParsedPrefs;
  when: WhenWhere;
  source: "AI" | "RULES";
  model?: string;
  aiError?: string; // why the AI was not used, shown in the UI
}

/**
 * Interprets free-text preferences. AI output is schema-constrained, zod-validated and merged
 * with the rule-based parse (allergies are unioned so AI can never remove one).
 */
export async function interpretFreeText(text: string, userId: string | null, areas: string[] = []): Promise<Interpretation> {
  const rules = parseFreeText(text);
  const rulesWhen = parseWhenWhere(text, areas);
  if (!text.trim()) return { parsed: rules, when: rulesWhen, source: "RULES" };

  const started = Date.now();
  const now = new Date();
  const result = await aiJsonResult(
    "You extract dining preferences from a diner's message for a restaurant reservation app in Kochi, India. " +
      `Today is ${now.toLocaleDateString("en-IN", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}. ` +
      "Only extract what the message states; use null or empty arrays for anything not mentioned. Never guess allergies. " +
      "Budget is the total for the whole party in INR ('3k' = 3000; if a per-person amount is given, multiply by guests).",
    text.slice(0, 1000),
    buildJsonSchema(areas),
  );
  const ai = result.ok ? result : null;
  const validated = ai ? aiPrefsSchema.safeParse(ai.data) : null;
  if (validated && !validated.success) console.warn("[autopilot] AI output failed validation; using rules");
  await prisma.aiInteraction.create({
    data: {
      userId,
      feature: "AUTOPILOT_PARSE",
      prompt: text.slice(0, 300),
      response: validated?.success ? JSON.stringify(validated.data).slice(0, 1000) : "fallback:rules",
      usedModel: Boolean(validated?.success),
      model: ai?.model ?? null,
      latencyMs: Date.now() - started,
    },
  });
  if (!ai || !validated?.success) {
    return {
      parsed: rules,
      when: rulesWhen,
      source: "RULES",
      aiError: result.ok ? "Gemini's answer did not pass validation." : describeAiError(result.error),
    };
  }

  const d = validated.data;
  const merged: ParsedPrefs = {
    budget: d.budget ?? rules.budget,
    guests: d.guests ?? rules.guests,
    minutes: d.minutes ?? rules.minutes,
    dietType: d.dietType && d.dietType !== "ANY" ? d.dietType : rules.dietType,
    spiceMax: d.spiceMax ?? rules.spiceMax,
    allergies: [...new Set([...rules.allergies, ...d.allergies])],
    otherAllergies: rules.otherAllergies, // the AI may only answer with the app's own allergens
    dislikes: [...new Set([...rules.dislikes, ...d.dislikes.map((s) => s.toLowerCase())])],
    cuisines: [...new Set([...rules.cuisines, ...d.cuisines.filter((c) => KNOWN_CUISINES.includes(c))])],
    notes: [],
  };
  if (merged.budget) merged.notes.push(`Budget: ₹${merged.budget.toLocaleString("en-IN")}`);
  if (merged.guests) merged.notes.push(`Guests: ${merged.guests}`);
  if (merged.minutes) merged.notes.push(`Time available: ${merged.minutes} min`);
  if (merged.dietType) merged.notes.push(`Diet: ${merged.dietType.toLowerCase()}`);
  if (merged.spiceMax != null) merged.notes.push(`Max spice level: ${merged.spiceMax}`);
  merged.allergies.forEach((a) => merged.notes.push(`Avoid allergen: ${a.replace("_", " ")}`));
  merged.otherAllergies.forEach((a) => merged.notes.push(`Avoid (allergy): ${a}`));
  merged.dislikes.forEach((a) => merged.notes.push(`Dislikes: ${a}`));
  merged.cuisines.forEach((c) => merged.notes.push(`Cuisine: ${c}`));

  const when: WhenWhere = {
    area: d.area && areas.includes(d.area) ? d.area : rulesWhen.area,
    dayOffset: d.dayOffset ?? rulesWhen.dayOffset,
    time: d.time ?? rulesWhen.time,
  };
  return { parsed: merged, when, source: "AI", model: ai.model };
}

export type PlanSummary = { ok: true; text: string; model: string } | { ok: false; reason: string };

/**
 * Gemini's short comparison of the ranked plans. Grounded: it only sees the numbers Autopilot
 * computed, and never changes the ranking. Returns the failure reason instead of hiding it.
 */
export async function summarizePlans(
  input: AutopilotInput,
  result: AutopilotResult,
  userText: string,
  userId: string | null,
): Promise<PlanSummary> {
  const allergies = [...input.prefs.allergies, ...(input.prefs.otherAllergies ?? [])];
  const facts: string[] = [
    `Request: ${input.guests} guests, total budget ${inr(input.budget)}, ${input.minutes} min available, at ${fmtDateTime(input.startAt)}` +
      `${input.area ? `, area ${input.area}` : ""}${input.cuisines.length ? `, cuisines ${input.cuisines.join("/")}` : ""}` +
      `${input.prefs.dietType !== "ANY" ? `, diet ${input.prefs.dietType.toLowerCase()}` : ""}` +
      `${allergies.length ? `, allergies ${allergies.join(", ")}` : ""}.`,
  ];
  if (userText) facts.push(`Diner's own words: "${userText.slice(0, 300)}"`);
  result.plans.slice(0, 3).forEach((p, i) => {
    const pct = (n: number) => Math.round(n * 100);
    facts.push(
      `Plan #${i + 1}: ${p.name} (${p.area}), match score ${p.score}/100 ` +
        `(budget ${pct(p.breakdown.budget)}, table/time ${pct(p.breakdown.availability)}, wait ${pct(p.breakdown.wait)}, food ${pct(p.breakdown.preference)}, rating ${pct(p.breakdown.rating)}). ` +
        `Table ${p.slot.tableLabel} at ${fmtTime(p.slot.startAt)}${p.delayMinutes > 0 ? `, ${p.delayMinutes} min after the requested time` : ", at the requested time"}. ` +
        `Meal: ${p.meal.map((l) => `${l.quantity} x ${l.dish.name}`).join(", ")}; estimated total ${inr(p.total)} (${p.total <= input.budget ? `${inr(input.budget - p.total)} under` : `${inr(p.total - input.budget)} over`} budget); ` +
        `~${p.estMealMinutes} min meal. Reasons: ${p.reasons.join("; ")}.${p.warnings.length ? ` Warnings: ${p.warnings.join("; ")}.` : ""}`,
    );
  });
  if (result.excluded.length) facts.push(`Excluded: ${result.excluded.slice(0, 6).map((e) => `${e.name} (${e.reason})`).join("; ")}.`);
  if (result.plans.length === 0) facts.push("No restaurant met every hard constraint.");

  const system =
    "You are SmartDine Autopilot's concierge. Explain the ranked dining plans to the diner in 3-5 short sentences, plain text, no markdown. " +
    "Use ONLY the FACTS: never invent dishes, prices, times, ratings or availability, and never change the ranking. " +
    "Say why plan #1 fits best, name the main trade-off against #2 (if any), and mention a warning only if it matters. " +
    "If there are no plans, explain which constraint blocked most restaurants and which single change (time, budget, time available, area) would most likely help. " +
    "If allergies are listed, remind them to confirm with restaurant staff. Address the diner as 'you'.";

  const started = Date.now();
  const ai = await aiChat(system, [], `FACTS:\n- ${facts.join("\n- ")}`, 600);
  await prisma.aiInteraction.create({
    data: {
      userId,
      feature: "AUTOPILOT_SUMMARY",
      prompt: facts[0].slice(0, 300),
      response: ai.ok ? ai.text.slice(0, 2000) : `fallback:${ai.error.kind}`,
      usedModel: ai.ok,
      model: ai.ok ? ai.model : null,
      latencyMs: Date.now() - started,
    },
  });
  return ai.ok ? { ok: true, text: ai.text, model: ai.model } : { ok: false, reason: describeAiError(ai.error) };
}
