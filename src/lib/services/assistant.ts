// FR-13 / SRS 4.5 AI Dining Assistant: controlled retrieval from application data.
// Gemini holds the conversation, but every restaurant fact it may use is retrieved here from the
// database and passed in as FACTS. When Gemini is unavailable a deterministic reply is built from
// the same facts, and the reason is returned so the UI can show it.

import { ACTIVE_STATUSES } from "../logic/status";
import type { User } from "@prisma/client";
import { prisma } from "../db";
import { aiChat, describeAiError, type ChatTurn } from "../ai";
import { detectIntents, mentionedRestaurants, type Intent } from "../logic/intent";
import {
  describeFilters,
  detectAct,
  hasFilters,
  matchCatalog,
  mergeFilters,
  parseFilters,
  type DialogAct,
  type SearchFilters,
} from "../logic/conversation";
import { assessDish } from "../logic/allergens";
import { fmtDateTime, fmtHM, fmtTime, inr } from "../format";
import { toDateInput } from "../logic/time";
import { daySlots } from "./reservations";
import { prefsOf, toDish } from "./menu";
import { estimateForEntry, openQueueWhere } from "./queue";

export interface HistoryTurn {
  role: "user" | "bot";
  text: string;
}

export interface AssistantContext {
  history: HistoryTurn[]; // oldest first, without the current question
  suggested: string[]; // restaurant names already suggested in this chat
}

export type ProviderInfo = { mode: "gemini"; model: string } | { mode: "fallback"; reason: string };

export interface AssistantAnswer {
  answer: string;
  facts: string[];
  usedAI: boolean;
  intents: Intent[];
  act?: DialogAct;
  suggested?: string[]; // restaurants named in this answer
  provider?: ProviderInfo;
}

const MAX_HISTORY = 12;
const MAX_CATALOG = 25;

type Loaded = Awaited<ReturnType<typeof loadRestaurants>>[number];

function loadRestaurants() {
  return prisma.restaurant.findMany({
    where: { status: "APPROVED" },
    include: { menuItems: { include: { ingredients: true } }, tables: true },
    orderBy: [{ rating: "desc" }, { ratingCount: "desc" }],
  });
}

const FOLLOW_UP_REF = /\b(it|there|that (one|place|restaurant)|this (one|place|restaurant)|the first|the second|same place)\b/;

/** Names that appear verbatim in a text, in order of the restaurant list. */
function namedIn(text: string, restaurants: Loaded[]): string[] {
  const t = text.toLowerCase();
  return restaurants.filter((r) => t.includes(r.name.toLowerCase())).map((r) => r.name);
}

function catalogLine(r: Loaded, tags: string[]): string {
  const rating = r.ratingCount ? `rating ${r.rating.toFixed(1)} (${r.ratingCount} reviews)` : "no ratings yet";
  const booking = r.acceptingBookings ? "" : "; online bookings paused";
  const tag = tags.length ? ` [${tags.join(", ")}]` : "";
  return `${r.name} - ${r.area}; cuisines ${r.cuisines}; avg ${inr(r.avgCostPerPerson)} per person; ${rating}; open ${fmtHM(r.openTime)}-${fmtHM(r.closeTime)}${booking}${tag}`;
}

async function detailFacts(
  q: string,
  user: User | null,
  intents: Intent[],
  focus: Loaded[],
  filters: SearchFilters,
): Promise<string[]> {
  const facts: string[] = [];
  const prefs = prefsOf(user);

  if (intents.includes("MENU") || intents.includes("DIET") || intents.includes("PRICE")) {
    const wantsVeg = filters.veg === true;
    for (const r of focus.slice(0, 3)) {
      const items = r.menuItems
        .filter((m) => m.available)
        .filter((m) => !wantsVeg || m.dietType !== "NON_VEG")
        .sort((a, b) => a.price - b.price)
        .slice(0, 10);
      if (items.length === 0) {
        facts.push(`${r.name} has no ${wantsVeg ? "vegetarian " : ""}menu items listed.`);
        continue;
      }
      facts.push(
        `${r.name} menu${wantsVeg ? " (veg)" : ""}: ` +
          items
            .map((m) => {
              const s = assessDish(toDish(m), prefs);
              const flag = s.allergenConflicts.length ? " [conflicts with your allergies]" : s.dataMissing ? " [allergen data not provided]" : "";
              return `${m.name} ${inr(m.price)} (${m.dietType.toLowerCase().replace("_", "-")}, ~${m.prepMinutes} min prep)${flag}`;
            })
            .join("; ") +
          ".",
      );
    }
  }

  if (intents.includes("AVAILABILITY")) {
    const date = /tomorrow/.test(q) ? new Date(Date.now() + 86_400_000) : new Date();
    const party = filters.partySize ?? 2;
    for (const r of focus.slice(0, 3)) {
      if (!r.acceptingBookings) {
        facts.push(`${r.name} has paused online bookings${r.pauseNote ? `: ${r.pauseNote}` : ""}.`);
        continue;
      }
      const options = await daySlots(r, toDateInput(date), party);
      const open = options.filter((o) => o.table).slice(0, 6);
      facts.push(
        open.length
          ? `${r.name} has tables for ${party} on ${toDateInput(date)} at: ${open.map((o) => fmtTime(o.startAt)).join(", ")} (from current bookings).`
          : `${r.name} has no free tables for ${party} on ${toDateInput(date)}.`,
      );
    }
  }

  if (intents.includes("DEALS")) {
    const deals = await prisma.surplusDeal.findMany({
      where: { active: true, safetyConfirmed: true, expiresAt: { gt: new Date() }, restaurant: { status: "APPROVED" } },
      include: { restaurant: true },
    });
    const live = deals.filter((d) => d.claimed < d.quantity);
    facts.push(
      live.length
        ? `Surplus deals now: ${live.map((d) => `${d.title} at ${d.restaurant.name} ${inr(d.dealPrice)} (was ${inr(d.originalPrice)}), ${d.quantity - d.claimed} left, pickup until ${fmtTime(d.pickupEnd)}`).join("; ")}.`
        : "There are no surplus deals available right now.",
    );
  }

  if (user && (intents.includes("BOOKINGS") || intents.includes("QUEUE"))) {
    const reservations = await prisma.reservation.findMany({
      where: { customerId: user.id, status: { in: ACTIVE_STATUSES }, startAt: { gt: new Date(Date.now() - 3 * 3600_000) } },
      include: { restaurant: true, table: true },
      orderBy: { startAt: "asc" },
    });
    facts.push(
      reservations.length
        ? `Your upcoming reservations: ${reservations.map((r) => `${r.restaurant.name}, ${fmtDateTime(r.startAt)}, party of ${r.partySize}, table ${r.table.label}`).join("; ")}.`
        : "You have no upcoming reservations.",
    );
    const entries = await prisma.waitlistEntry.findMany({
      where: { customerId: user.id, ...openQueueWhere() },
      include: { restaurant: { include: { tables: true } } },
    });
    for (const e of entries) {
      const est = await estimateForEntry(e, e.restaurant);
      facts.push(
        `You are #${est.position} in the queue at ${e.restaurant.name} (rule-based estimate ~${est.ruleBasedMinutes} min${est.staffMinutes != null ? `; staff estimate ${est.staffMinutes} min` : ""}).`,
      );
    }
  } else if (!user && (intents.includes("BOOKINGS") || intents.includes("QUEUE"))) {
    facts.push("The user is not signed in, so their reservations and queue position cannot be shown. They need to sign in first.");
  }

  return facts;
}

const SYSTEM_RULES = `You are SmartDine's friendly dining assistant for restaurants in Kochi. You chat naturally, like a helpful host.

Grounding rules (strict):
- Restaurant names, cuisines, areas, prices, menus, hours, ratings, deals, table availability and bookings may come ONLY from the FACTS below. Never invent a restaurant, dish, price, time slot or availability.
- If the FACTS don't cover something, say you don't have that information and suggest where in the app to check (restaurant page, Reserve, Deals, My bookings).
- Only state table availability when a FACTS line gives it for that restaurant. Otherwise offer to check, or point to the Reserve page.
- If the user mentions allergies or dietary restrictions, remind them to confirm with restaurant staff.
- You cannot make, change or cancel bookings yourself. To book, point the user to the "Reserve a table" button on the restaurant's page.

Conversation rules:
- Reply to greetings and small talk briefly and warmly, then offer help. Do not list restaurants unless asked.
- Use the conversation history to resolve follow-ups like "yes", "no", "that one", "is it open now?", "show me another option".
- When recommending, pick 1-3 restaurants that fit the user's filters and say why in one line each. Don't dump the whole list.
- Prefer restaurants not tagged [already suggested]. When the user asks for another option or rejects one, never repeat an already suggested restaurant. If none are left that match, say so and offer to relax a filter.
- If nothing matches the user's filters, say so plainly and suggest the closest options from FACTS.
- When a request is vague, ask one short clarifying question (budget, cuisine, area or party size).
- Keep replies under 120 words. Plain text, short paragraphs or "- " bullets. No markdown headings, no bold.
- End with a short, relevant follow-up question or offer when it helps the conversation.`;

function buildSystem(opts: {
  act: DialogAct;
  filters: SearchFilters;
  catalog: string[];
  details: string[];
  user: User | null;
}): string {
  const now = new Date();
  const lines = [
    SYSTEM_RULES,
    "",
    `Current date and time: ${now.toLocaleString("en-IN", { dateStyle: "full", timeStyle: "short" })}.`,
    `User: ${opts.user ? `signed in as ${opts.user.name}` : "not signed in"}.`,
    `Detected message type: ${opts.act}.`,
    `User's stated preferences so far: ${hasFilters(opts.filters) ? describeFilters(opts.filters) : "none yet"}.`,
    "",
    "FACTS - restaurants on SmartDine (tags: [matches filters], [already suggested]):",
    ...opts.catalog.map((c) => `- ${c}`),
  ];
  if (opts.details.length) lines.push("", "FACTS - details retrieved for this message:", ...opts.details.map((d) => `- ${d}`));
  return lines.join("\n");
}

/** Deterministic reply used only when Gemini is unavailable. */
function fallbackReply(opts: {
  act: DialogAct;
  intents: Intent[];
  filters: SearchFilters;
  matches: Loaded[];
  suggested: Set<string>;
  focus: Loaded[];
  details: string[];
  generalSearch: boolean; // no specific restaurant named or referenced
}): { text: string; picks: string[] } {
  const { act, intents, filters, matches, suggested, details } = opts;
  if (act === "GREETING")
    return {
      text: "Hi! I can help you find a restaurant, check menus, opening hours, free tables, deals or your bookings. What are you in the mood for?",
      picks: [],
    };
  if (act === "THANKS") return { text: "You're welcome! Anything else I can help you find?", picks: [] };
  if (act === "BYE") return { text: "Enjoy your meal! Come back anytime.", picks: [] };

  const lookup = intents.some((i) => ["HOURS", "AVAILABILITY", "DEALS", "BOOKINGS", "QUEUE"].includes(i));
  const recommend =
    act === "ANOTHER" ||
    act === "DENY" ||
    (intents.includes("RECOMMEND") && details.length === 0) ||
    (opts.generalSearch && hasFilters(filters) && !lookup);
  if (recommend) {
    const fresh = matches.filter((r) => !suggested.has(r.name));
    const label = hasFilters(filters) ? ` for ${describeFilters(filters)}` : "";
    if (matches.length === 0)
      return { text: `I couldn't find a restaurant${label}. Try a different cuisine, area or budget.`, picks: [] };
    if (fresh.length === 0)
      return {
        text: `I've already shown you every restaurant that matches${hasFilters(filters) ? ` (${describeFilters(filters)})` : ""}. Want me to relax one of the filters?`,
        picks: [],
      };
    const picks = fresh.slice(0, act === "ANOTHER" || act === "DENY" ? 1 : 3);
    const lines = picks.map((r) => `- ${r.name} (${r.area}): ${r.cuisines}, about ${inr(r.avgCostPerPerson)} per person.`);
    const intro = act === "ANOTHER" || act === "DENY" ? "Here's another option" : "Here are some options";
    return {
      text: `${intro}${label}:\n${lines.join("\n")}\nWant the menu, hours or free tables for one of them?`,
      picks: picks.map((r) => r.name),
    };
  }

  if (details.length) return { text: `Here is what SmartDine's current data shows:\n- ${details.join("\n- ")}`, picks: [] };
  if (act === "AFFIRM" && opts.focus.length)
    return { text: `What would you like to know about ${opts.focus[0].name}: menu, hours or free tables?`, picks: [] };
  return {
    text: "I can help with restaurants, menus, hours, free tables, deals and your bookings. Could you tell me a bit more about what you're looking for?",
    picks: [],
  };
}

function cleanHistory(history: HistoryTurn[]): ChatTurn[] {
  const turns = history
    .filter((t) => t && (t.role === "user" || t.role === "bot") && typeof t.text === "string" && t.text.trim())
    .slice(-MAX_HISTORY)
    .map<ChatTurn>((t) => ({ role: t.role === "bot" ? "model" : "user", text: t.text.slice(0, 1000) }));
  while (turns.length && turns[0].role !== "user") turns.shift(); // Gemini chats start with a user turn
  return turns;
}

export async function askAssistant(
  question: string,
  user: User | null,
  ctx: AssistantContext = { history: [], suggested: [] },
): Promise<AssistantAnswer> {
  const q = question.trim().slice(0, 500);
  const ql = q.toLowerCase();
  const started = Date.now();
  const restaurants = await loadRestaurants();

  const act = detectAct(q);
  const userTurns = ctx.history.filter((t) => t.role === "user").map((t) => t.text);
  const lastQuery = [...userTurns].reverse().find((t) => detectAct(t) === "QUERY");

  // Follow-ups ("yes", "another option") inherit the topic of the last real question.
  let intents: Intent[];
  if (act === "GREETING" || act === "THANKS" || act === "BYE") intents = [];
  else if (act === "ANOTHER" || act === "DENY") intents = ["RECOMMEND"];
  else if (act === "AFFIRM") intents = lastQuery ? detectIntents(lastQuery) : ["RECOMMEND"];
  else intents = detectIntents(q);

  const filters = mergeFilters([...userTurns, q].map((t) => parseFilters(t, restaurants)));
  const valid = new Set(restaurants.map((r) => r.name));
  const suggested = new Set(ctx.suggested.filter((n) => valid.has(n)));

  // Which restaurants the message is about: named now, or referenced from the last suggestion.
  // Area names are removed first so "Fort Kochi" does not match "Trattoria Fort".
  const withoutAreas = restaurants.reduce((t, r) => t.split(r.area.toLowerCase()).join(" "), ql);
  const named = mentionedRestaurants(withoutAreas, restaurants);
  const lastSuggested = [...ctx.suggested].reverse().find((n) => valid.has(n));
  const referenced =
    named.length === 0 && lastSuggested && (act === "AFFIRM" || FOLLOW_UP_REF.test(ql))
      ? restaurants.filter((r) => r.name === lastSuggested)
      : [];
  const matches = matchCatalog(restaurants, filters);
  const focus = named.length ? named : referenced.length ? referenced : matches.filter((r) => !suggested.has(r.name)).concat(matches.filter((r) => suggested.has(r.name)));

  const dateText = act === "QUERY" ? ql : `${lastQuery ?? ""} ${ql}`.toLowerCase();
  const details = await detailFacts(dateText, user, intents, focus, filters);
  const matchSet = new Set(matches.map((r) => r.name));
  const catalog = restaurants.slice(0, MAX_CATALOG).map((r) => {
    const tags: string[] = [];
    if (hasFilters(filters) && matchSet.has(r.name)) tags.push("matches filters");
    if (suggested.has(r.name)) tags.push("already suggested");
    return catalogLine(r, tags);
  });

  let answer: string;
  let provider: ProviderInfo;
  let suggestedNow: string[];

  const ai = await aiChat(buildSystem({ act, filters, catalog, details, user }), cleanHistory(ctx.history), q, 1024);
  if (ai.ok) {
    answer = ai.text;
    provider = { mode: "gemini", model: ai.model };
    suggestedNow = namedIn(answer, restaurants);
  } else {
    const fb = fallbackReply({ act, intents, filters, matches, suggested, focus, details, generalSearch: named.length === 0 && referenced.length === 0 });
    answer = fb.text;
    provider = { mode: "fallback", reason: describeAiError(ai.error) };
    suggestedNow = fb.picks;
  }

  await prisma.aiInteraction.create({
    data: {
      userId: user?.id ?? null,
      feature: "ASSISTANT",
      prompt: q.slice(0, 300),
      response: answer.slice(0, 2000),
      usedModel: ai.ok,
      model: ai.ok ? ai.model : `fallback:${ai.error.kind}`,
      latencyMs: Date.now() - started,
    },
  });

  return {
    answer,
    facts: [...details, ...(intents.includes("RECOMMEND") ? matches.map((r) => catalogLine(r, [])) : [])],
    usedAI: ai.ok,
    intents,
    act,
    suggested: suggestedNow,
    provider,
  };
}

