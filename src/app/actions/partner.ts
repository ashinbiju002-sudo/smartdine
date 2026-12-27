"use server";

import { ACTIVE_STATUSES } from "@/lib/logic/status";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { withMessage } from "@/lib/format";
import { ALLERGENS } from "@/lib/logic/allergens";
import { combineDateTime, parseHM, timeAround, toDateInput } from "@/lib/logic/time";
import { cancelReservation, setReservationStatus } from "@/lib/services/reservations";
import { confirmCheckIn, lookupPass, undoCheckIn, type ScanResult } from "@/lib/services/checkin";
import { fail, type Result } from "@/lib/result";
import { staffQueueAction } from "@/lib/services/queue";
import { updateServingTask } from "@/lib/services/orders";
import { notifyDealSubscribers } from "@/lib/services/deals";
import { recordDetailsChange } from "@/lib/services/verification";
import { setRestaurantLocation } from "@/lib/services/location";
import { notify } from "@/lib/notify";
import { safeImageUrl, safePath } from "@/lib/safe";
import { logActivity } from "@/lib/activity";
import { FLOOR_COLS, MAX_FLOOR_ROWS, TABLE_SHAPES } from "@/lib/logic/floor";
import { SEAT_FEATURES, parseFeatures } from "@/lib/interior/schema";
import { revalidatePath } from "next/cache";

/** Where to send the partner after an action: a validated same-site path from the form, or a default. */
function back(fd: FormData, fallback: string): string {
  return safePath(str(fd, "back"), fallback);
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

const hm = z.string().refine((v) => {
  try {
    parseHM(v);
    return true;
  } catch {
    return false;
  }
}, "Use HH:MM time");

const restaurantSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500),
  cuisines: z.string().trim().min(2).max(120),
  area: z.string().trim().min(2).max(60),
  address: z.string().trim().min(5).max(200),
  priceLevel: z.coerce.number().int().min(1).max(4),
  avgCostPerPerson: z.coerce.number().int().min(50).max(20000),
  openTime: hm,
  closeTime: hm,
  slotMinutes: z.coerce.number().int().refine((v) => [15, 30, 60].includes(v), "Slot must be 15, 30 or 60 minutes"),
  diningMinutes: z.coerce.number().int().min(30).max(240),
  taxRate: z.coerce.number().min(0).max(30),
  serviceRate: z.coerce.number().min(0).max(20),
  cancelCutoffMin: z.coerce.number().int().min(0).max(1440),
  depositPerGuest: z.coerce.number().int().min(0).max(5000),
  offerWindowMin: z.coerce.number().int().min(2).max(60),
});

function parseRestaurant(fd: FormData) {
  const raw = Object.fromEntries(Object.keys(restaurantSchema.shape).map((k) => [k, fd.get(k) ?? ""]));
  const parsed = restaurantSchema.safeParse(raw);
  if (!parsed.success) return { error: `${parsed.error.issues[0].path.join(".")}: ${parsed.error.issues[0].message}` } as const;
  const d = parsed.data;
  // Hours may run past midnight (22:00-02:00), but the day must fit at least one full sitting.
  let openSpan = parseHM(d.closeTime) - parseHM(d.openTime);
  if (openSpan <= 0) openSpan += 24 * 60;
  if (d.openTime === d.closeTime || openSpan < d.diningMinutes) {
    return { error: `Opening hours must cover at least one ${d.diningMinutes}-minute sitting. Check the opening and closing times.` } as const;
  }
  return {
    data: {
      ...d,
      cuisines: d.cuisines
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(", "),
      taxRate: d.taxRate / 100,
      serviceRate: d.serviceRate / 100,
    },
  } as const;
}

export async function updateRestaurantAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const p = parseRestaurant(fd);
  if ("error" in p) redirect(withMessage("/partner/settings", "error", p.error ?? "Invalid details"));
  const imageUrl = safeImageUrl(str(fd, "imageUrl"));
  if (imageUrl === null) redirect(withMessage("/partner/settings", "error", "Photo must be an https:// image URL or a /images/... path."));
  await prisma.restaurant.update({ where: { id: restaurant.id }, data: { ...p.data, imageUrl } });
  await logActivity(user.id, "RESTAURANT_UPDATED", "Restaurant", restaurant.id, "profile updated");
  const changes = (["name", "address", "area"] as const).filter((k) => p.data[k] !== restaurant[k]).map((k) => `${k} changed from "${restaurant[k]}" to "${p.data[k]}"`);
  if (changes.length) await recordDetailsChange(user, restaurant.id, changes.join("; "));
  redirect(withMessage("/partner/settings", "ok", "Restaurant profile updated."));
}

export async function updateLocationAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const num = (k: string) => (str(fd, k) === "" ? null : Number(str(fd, k)));
  const r = await setRestaurantLocation(user, restaurant.id, num("latitude"), num("longitude"));
  redirect(withMessage("/partner/settings", r.ok ? "ok" : "error", r.ok ? "Map location saved." : r.error));
}

export async function updateWaitEstimateAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const raw = str(fd, "walkInWaitMin");
  const minutes = raw === "" ? null : Number(raw);
  if (minutes != null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 300)) {
    redirect(withMessage(back(fd, "/partner"), "error", "Wait must be 0-300 minutes."));
  }
  await prisma.restaurant.update({
    where: { id: restaurant.id },
    data: { walkInWaitMin: minutes, walkInWaitAt: minutes == null ? null : new Date() },
  });
  redirect(withMessage(back(fd, "/partner"), "ok", "Walk-in wait estimate updated."));
}

export async function addTableAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const label = str(fd, "label").slice(0, 20);
  const capacity = Number(str(fd, "capacity"));
  if (!label || !Number.isInteger(capacity) || capacity < 1 || capacity > 20) {
    redirect(withMessage("/partner/tables", "error", "Enter a label and a capacity of 1-20."));
  }
  const clash = await prisma.restaurantTable.findFirst({ where: { restaurantId: restaurant.id, label } });
  if (clash) redirect(withMessage("/partner/tables", "error", "A table with that label already exists."));
  await prisma.restaurantTable.create({ data: { restaurantId: restaurant.id, label, capacity } });
  redirect(withMessage("/partner/tables", "ok", `Table ${label} added.`));
}

export async function toggleTableAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const table = await prisma.restaurantTable.findFirst({ where: { id: str(fd, "tableId"), restaurantId: restaurant.id } });
  if (!table) redirect(withMessage("/partner/tables", "error", "Table not found."));
  if (table.active) {
    // Upcoming guests keep their table; staff must move them first so nobody arrives to a closed table.
    const upcoming = await prisma.reservation.count({
      where: { tableId: table.id, status: { in: ACTIVE_STATUSES }, endAt: { gt: new Date() } },
    });
    if (upcoming > 0) {
      redirect(
        withMessage("/partner/tables", "error", `${table.label} has ${upcoming} upcoming booking${upcoming === 1 ? "" : "s"}. Move or cancel ${upcoming === 1 ? "it" : "them"} before taking the table out of service.`),
      );
    }
  }
  await prisma.restaurantTable.update({ where: { id: table.id }, data: { active: !table.active } });
  redirect(withMessage("/partner/tables", "ok", `Table ${table.label} ${table.active ? "taken out of service" : "back in service"}.`));
}

const itemSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300),
  price: z.coerce.number().int().min(1).max(100000),
  course: z.enum(["STARTER", "MAIN", "DESSERT", "BEVERAGE"]),
  prepMinutes: z.coerce.number().int().min(1).max(180),
  dietType: z.enum(["VEGAN", "VEGETARIAN", "NON_VEG"]),
  spiceLevel: z.coerce.number().int().min(0).max(4),
  customizations: z.string().trim().max(200),
});

/**
 * Ingredients textarea: one per line, "name | allergen | removable".
 * Example: "Cashew paste | tree_nut" or "Onion | | removable".
 */
function parseIngredients(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.split("|").map((p) => p.trim()))
    .filter((parts) => parts[0])
    .slice(0, 30)
    .map(([name, tag, removable]) => ({
      name: name.slice(0, 60),
      allergenTag: tag && (ALLERGENS as readonly string[]).includes(tag.toLowerCase()) ? tag.toLowerCase() : null,
      removable: (removable ?? "").toLowerCase().startsWith("remov"),
    }));
}

export async function addMenuItemAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const parsed = itemSchema.safeParse({
    name: fd.get("name"),
    description: fd.get("description") ?? "",
    price: fd.get("price"),
    course: fd.get("course"),
    prepMinutes: fd.get("prepMinutes"),
    dietType: fd.get("dietType"),
    spiceLevel: fd.get("spiceLevel"),
    customizations: fd.get("customizations") ?? "",
  });
  if (!parsed.success) redirect(withMessage(back(fd, "/partner/menu"), "error", `${parsed.error.issues[0].path.join(".")}: ${parsed.error.issues[0].message}`));
  const ingredients = parseIngredients(str(fd, "ingredients"));
  // Ingredient data counts as "known" only when staff explicitly confirm the list is complete.
  const ingredientsKnown = str(fd, "ingredientsComplete") === "on" && ingredients.length > 0;
  const categoryName = str(fd, "category").slice(0, 40) || parsed.data.course;
  let category = await prisma.menuCategory.findFirst({ where: { restaurantId: restaurant.id, name: categoryName } });
  category ??= await prisma.menuCategory.create({ data: { restaurantId: restaurant.id, name: categoryName } });
  await prisma.menuItem.create({
    data: {
      ...parsed.data,
      restaurantId: restaurant.id,
      categoryId: category.id,
      preorderable: str(fd, "preorderable") === "on",
      ingredientsKnown,
      ingredients: { create: ingredients },
    },
  });
  redirect(withMessage(back(fd, "/partner/menu"), "ok", `${parsed.data.name} added.`));
}

export async function toggleMenuItemAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const item = await prisma.menuItem.findFirst({ where: { id: str(fd, "itemId"), restaurantId: restaurant.id } });
  if (!item) redirect(withMessage("/partner/menu", "error", "Item not found."));
  const field = str(fd, "field");
  if (field === "preorderable") {
    await prisma.menuItem.update({ where: { id: item.id }, data: { preorderable: !item.preorderable } });
  } else {
    await prisma.menuItem.update({ where: { id: item.id }, data: { available: !item.available } });
  }
  redirect(withMessage(back(fd, "/partner/menu"), "ok", `${item.name} updated.`));
}

export async function updateMenuItemAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const item = await prisma.menuItem.findFirst({ where: { id: str(fd, "itemId"), restaurantId: restaurant.id } });
  if (!item) redirect(withMessage(back(fd, "/partner/menu"), "error", "Item not found."));
  const price = Number(str(fd, "price"));
  const prepMinutes = Number(str(fd, "prepMinutes"));
  if (!Number.isInteger(price) || price < 1 || price > 100000 || !Number.isInteger(prepMinutes) || prepMinutes < 1 || prepMinutes > 180) {
    redirect(withMessage(back(fd, "/partner/menu"), "error", "Enter a valid price and prep time."));
  }
  const ingredientsText = String(fd.get("ingredients") ?? "");
  const ingredients = parseIngredients(ingredientsText);
  // The full edit form also sends the dish details; the quick price form sends only price and prep.
  let details: Partial<z.infer<typeof itemSchema>> & { categoryId?: string } = {};
  if (fd.has("name")) {
    const parsed = itemSchema.safeParse({
      name: fd.get("name"),
      description: fd.get("description") ?? "",
      price,
      course: fd.get("course"),
      prepMinutes,
      dietType: fd.get("dietType"),
      spiceLevel: fd.get("spiceLevel"),
      customizations: fd.get("customizations") ?? "",
    });
    if (!parsed.success) redirect(withMessage(back(fd, "/partner/menu"), "error", `${parsed.error.issues[0].path.join(".")}: ${parsed.error.issues[0].message}`));
    details = parsed.data;
    const categoryName = str(fd, "category").slice(0, 40);
    if (categoryName) {
      let category = await prisma.menuCategory.findFirst({ where: { restaurantId: restaurant.id, name: categoryName } });
      category ??= await prisma.menuCategory.create({ data: { restaurantId: restaurant.id, name: categoryName } });
      details.categoryId = category.id;
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.menuItemIngredient.deleteMany({ where: { menuItemId: item.id } });
    await tx.menuItem.update({
      where: { id: item.id },
      data: {
        ...details,
        price,
        prepMinutes,
        ...(fd.has("name") ? { preorderable: str(fd, "preorderable") === "on" } : {}),
        ingredientsKnown: str(fd, "ingredientsComplete") === "on" && ingredients.length > 0,
        ingredients: { create: ingredients },
      },
    });
  });
  redirect(withMessage(back(fd, "/partner/menu"), "ok", `${details.name ?? item.name} saved.`));
}

export async function reservationStatusAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const r = await setReservationStatus(str(fd, "reservationId"), restaurant.id, str(fd, "status"), user.id);
  if (r.ok) await logActivity(user.id, "RESERVATION_STATUS", "Reservation", str(fd, "reservationId"), `marked ${str(fd, "status").toLowerCase()}`);
  redirect(withMessage(back(fd, "/partner"), r.ok ? "ok" : "error", r.ok ? "Reservation updated." : r.error));
}

export async function partnerCancelReservationAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const res = await prisma.reservation.findFirst({ where: { id: str(fd, "reservationId"), restaurantId: restaurant.id } });
  if (!res) redirect(withMessage(back(fd, "/partner"), "error", "Reservation not found."));
  const r = await cancelReservation(res.id, user);
  redirect(withMessage(back(fd, "/partner"), r.ok ? "ok" : "error", r.ok ? "Reservation cancelled; recovery started for the released slot." : r.error));
}

export async function queueStaffAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const action = str(fd, "action");
  if (!["notify", "seat", "remove"].includes(action)) redirect("/partner");
  const r = await staffQueueAction(str(fd, "entryId"), restaurant.id, action as "notify" | "seat" | "remove");
  redirect(withMessage(back(fd, "/partner"), r.ok ? "ok" : "error", r.ok ? "Queue updated." : r.error));
}

export async function servingAdvanceAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const r = await updateServingTask(str(fd, "taskId"), restaurant.id, { type: "advance" });
  redirect(withMessage("/partner/kitchen", r.ok ? "ok" : "error", r.ok ? "Course status updated." : r.error));
}

export async function servingOverrideAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const task = await prisma.servingTask.findUnique({ where: { id: str(fd, "taskId") } });
  const startAt = task ? timeAround(task.targetServeAt, str(fd, "startTime")) : null;
  if (!startAt) redirect(withMessage("/partner/kitchen", "error", "Enter a valid start time."));
  const r = await updateServingTask(str(fd, "taskId"), restaurant.id, { type: "override", startAt });
  redirect(withMessage("/partner/kitchen", r.ok ? "ok" : "error", r.ok ? "Start time overridden." : r.error));
}

export async function createDealAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  if (restaurant.status !== "APPROVED") redirect(withMessage("/partner/deals", "error", "Deals can be published after your restaurant is approved."));
  if (str(fd, "safety") !== "on") redirect(withMessage("/partner/deals", "error", "Confirm food safety, storage and sale eligibility first."));
  const today = toDateInput(new Date());
  const pickupStart = combineDateTime(today, str(fd, "pickupStart"));
  const pickupEnd = combineDateTime(today, str(fd, "pickupEnd"));
  const originalPrice = Number(str(fd, "originalPrice"));
  const dealPrice = Number(str(fd, "dealPrice"));
  const quantity = Number(str(fd, "quantity"));
  const title = str(fd, "title").slice(0, 80);
  if (!title || !pickupStart || !pickupEnd || pickupEnd <= pickupStart || pickupEnd <= new Date()) {
    redirect(withMessage("/partner/deals", "error", "Enter a title and a valid pickup window later today."));
  }
  const wholePrices = Number.isInteger(originalPrice) && Number.isInteger(dealPrice) && originalPrice <= 100000;
  if (!(wholePrices && dealPrice > 0 && dealPrice < originalPrice && Number.isInteger(quantity) && quantity >= 1 && quantity <= 100)) {
    redirect(withMessage("/partner/deals", "error", "Use whole-rupee prices up to ₹100000, with the deal price below the original; quantity 1-100."));
  }
  const dietType = str(fd, "dietType");
  if (!["VEGETARIAN", "VEGAN", "NON_VEG"].includes(dietType)) {
    redirect(withMessage("/partner/deals", "error", "Choose whether the item is vegetarian, vegan or non-vegetarian."));
  }
  const imageUrl = safeImageUrl(str(fd, "imageUrl"));
  if (imageUrl === null) redirect(withMessage("/partner/deals", "error", "Photo must be an https:// image URL (or leave it empty to use your cover photo)."));
  const gramsRaw = str(fd, "portionGrams");
  const portionGrams = gramsRaw ? Number(gramsRaw) : null;
  if (portionGrams !== null && !(Number.isInteger(portionGrams) && portionGrams >= 10 && portionGrams <= 5000)) {
    redirect(withMessage("/partner/deals", "error", "Portion weight must be between 10 and 5000 grams."));
  }
  const deal = await prisma.surplusDeal.create({
    data: {
      restaurantId: restaurant.id,
      title,
      description: str(fd, "description").slice(0, 300),
      originalPrice,
      dealPrice,
      quantity,
      pickupStart,
      pickupEnd,
      expiresAt: pickupEnd,
      safetyConfirmed: true,
      dietType,
      imageUrl,
      portionGrams,
    },
  });
  const told = await notifyDealSubscribers(deal, restaurant);
  revalidatePath("/deals");
  redirect(withMessage("/partner/deals", "ok", `Surplus deal published.${told ? ` ${told} subscribed customer${told === 1 ? "" : "s"} notified.` : ""}`));
}

export async function deactivateDealAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  await prisma.surplusDeal.updateMany({ where: { id: str(fd, "dealId"), restaurantId: restaurant.id }, data: { active: false } });
  revalidatePath("/deals");
  redirect(withMessage("/partner/deals", "ok", "Deal withdrawn."));
}

/** Edit a published deal: price, portions (never below what is already claimed), description and pickup end. */
export async function updateDealAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const deal = await prisma.surplusDeal.findFirst({ where: { id: str(fd, "dealId"), restaurantId: restaurant.id } });
  if (!deal) redirect(withMessage("/partner/deals", "error", "Deal not found."));
  if (!deal.active) redirect(withMessage("/partner/deals", "error", "A withdrawn deal cannot be edited. Publish a new one instead."));
  const dealPrice = Number(str(fd, "dealPrice"));
  const quantity = Number(str(fd, "quantity"));
  const pickupEnd = combineDateTime(toDateInput(deal.pickupStart), str(fd, "pickupEnd"));
  if (!(Number.isInteger(dealPrice) && dealPrice > 0 && dealPrice < deal.originalPrice)) {
    redirect(withMessage(`/partner/deals?edit=${deal.id}`, "error", `Deal price must be below the original price (₹${deal.originalPrice}).`));
  }
  if (!(Number.isInteger(quantity) && quantity >= Math.max(1, deal.claimed) && quantity <= 100)) {
    redirect(withMessage(`/partner/deals?edit=${deal.id}`, "error", `Portions must be between ${Math.max(1, deal.claimed)} (already claimed) and 100.`));
  }
  if (!pickupEnd || pickupEnd <= deal.pickupStart || pickupEnd <= new Date()) {
    redirect(withMessage(`/partner/deals?edit=${deal.id}`, "error", "Pickup must end after it starts and later than now."));
  }
  await prisma.surplusDeal.update({
    where: { id: deal.id },
    data: { dealPrice, quantity, pickupEnd, expiresAt: pickupEnd, description: str(fd, "description").slice(0, 300) },
  });
  revalidatePath("/deals");
  redirect(withMessage("/partner/deals", "ok", "Deal updated."));
}

export async function claimPickedUpAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  await prisma.dealClaim.updateMany({
    where: { id: str(fd, "claimId"), status: "CLAIMED", deal: { restaurantId: restaurant.id } },
    data: { status: "PICKED_UP" },
  });
  redirect(withMessage("/partner/deals", "ok", "Marked as picked up."));
}

/** Availability control: pause / resume online bookings with an optional note shown to diners. */
export async function setAcceptingBookingsAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const accepting = str(fd, "accepting") === "1";
  const note = str(fd, "pauseNote").slice(0, 160) || null;
  await prisma.restaurant.update({ where: { id: restaurant.id }, data: { acceptingBookings: accepting, pauseNote: accepting ? null : note } });
  await logActivity(user.id, "RESTAURANT_BOOKINGS_TOGGLED", "Restaurant", restaurant.id, accepting ? "online bookings resumed" : `online bookings paused${note ? `: ${note}` : ""}`);
  revalidatePath(`/restaurants/${restaurant.id}`);
  redirect(
    withMessage(
      back(fd, "/partner/settings"),
      "ok",
      accepting ? "Online bookings are open again." : "Online bookings paused. Existing reservations are unaffected.",
    ),
  );
}

const layoutSchema = z
  .array(z.object({ id: z.string().min(1).max(40), x: z.number().int().min(0).max(FLOOR_COLS - 1), y: z.number().int().min(0).max(MAX_FLOOR_ROWS - 1), zone: z.string().trim().min(1).max(30), shape: z.enum(TABLE_SHAPES).optional(), features: z.array(z.enum(SEAT_FEATURES)).max(SEAT_FEATURES.length).optional() }))
  .max(200);

/** Saves the floor plan from the drag-and-drop editor (JSON of table positions + zones). */
export async function saveFloorLayoutAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  let raw: unknown;
  try {
    raw = JSON.parse(str(fd, "layout"));
  } catch {
    redirect(withMessage("/partner/tables", "error", "Layout could not be read. Please try again."));
  }
  const parsed = layoutSchema.safeParse(raw);
  if (!parsed.success) redirect(withMessage("/partner/tables", "error", "Layout contains invalid positions."));
  const cells = new Set(parsed.data.map((t) => `${t.x},${t.y}`));
  if (cells.size !== parsed.data.length) redirect(withMessage("/partner/tables", "error", "Two tables cannot share the same spot."));
  const own = await prisma.restaurantTable.findMany({ where: { restaurantId: restaurant.id }, select: { id: true } });
  const ownIds = new Set(own.map((t) => t.id));
  if (parsed.data.some((t) => !ownIds.has(t.id))) redirect(withMessage("/partner/tables", "error", "Unknown table in layout."));
  await prisma.$transaction(
    parsed.data.map((t) => prisma.restaurantTable.update({ where: { id: t.id }, data: { posX: t.x, posY: t.y, zone: t.zone, ...(t.shape ? { shape: t.shape } : {}), ...(t.features ? { features: [...new Set(t.features)].join(",") } : {}) } })),
  );
  await logActivity(user.id, "SETTINGS_CHANGED", "Restaurant", restaurant.id, `floor plan saved (${parsed.data.length} tables)`);
  redirect(withMessage("/partner/tables", "ok", "Floor plan saved. Diners now see this layout when picking a table."));
}

/** Edit a table's label, seats and area. Capacity can only shrink if no future booking needs the seats. */
export async function updateTableAction(fd: FormData) {
  const { restaurant } = await requirePartner();
  const table = await prisma.restaurantTable.findFirst({ where: { id: str(fd, "tableId"), restaurantId: restaurant.id } });
  if (!table) redirect(withMessage("/partner/tables", "error", "Table not found."));
  const label = str(fd, "label").slice(0, 20);
  const capacity = Number(str(fd, "capacity"));
  const zone = str(fd, "zone").slice(0, 30) || "Main";
  // Seat features: checkboxes named "features" (only when the form carries them; otherwise unchanged).
  const features = fd.has("featuresPresent") ? parseFeatures(fd.getAll("features").map(String).join(",")).join(",") : undefined;
  if (!label || !Number.isInteger(capacity) || capacity < 1 || capacity > 20) redirect(withMessage("/partner/tables", "error", "Enter a label and a capacity of 1-20."));
  if (label !== table.label && (await prisma.restaurantTable.findFirst({ where: { restaurantId: restaurant.id, label } }))) {
    redirect(withMessage("/partner/tables", "error", "A table with that label already exists."));
  }
  if (capacity < table.capacity) {
    const bigger = await prisma.reservation.findFirst({
      where: { tableId: table.id, status: { in: ACTIVE_STATUSES }, endAt: { gt: new Date() }, partySize: { gt: capacity } },
    });
    if (bigger) redirect(withMessage("/partner/tables", "error", `An upcoming booking for ${bigger.partySize} uses ${table.label}; move it before reducing seats.`));
  }
  await prisma.restaurantTable.update({ where: { id: table.id }, data: { label, capacity, zone, ...(features !== undefined ? { features } : {}) } });
  redirect(withMessage("/partner/tables", "ok", `Table ${label} updated.`));
}

/** Public reply to a review (one reply per review; can be edited). Notifies the reviewer. */
export async function replyReviewAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const review = await prisma.review.findFirst({ where: { id: str(fd, "reviewId"), restaurantId: restaurant.id } });
  if (!review) redirect(withMessage("/partner/reviews", "error", "Review not found."));
  const reply = str(fd, "reply").slice(0, 600);
  if (reply.length < 2) redirect(withMessage("/partner/reviews", "error", "Write a reply first."));
  const first = !review.reply;
  await prisma.review.update({ where: { id: review.id }, data: { reply, repliedAt: new Date() } });
  if (first) {
    await notify(review.customerId, "REVIEW", `${restaurant.name} replied to your review`, reply.slice(0, 140), `/restaurants/${restaurant.id}#reviews`);
  }
  await logActivity(user.id, "REVIEW_REPLY", "Review", review.id, `${first ? "Replied" : "Edited reply"} to a ${review.rating}-star review`);
  revalidatePath(`/restaurants/${restaurant.id}`);
  redirect(withMessage(back(fd, "/partner/reviews"), "ok", first ? "Reply posted." : "Reply updated."));
}

/** Price change across a menu category or the whole menu, in percent (rounded to the rupee). */
export async function bulkPriceAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const pct = Number(str(fd, "percent"));
  if (!Number.isFinite(pct) || pct < -50 || pct > 50 || pct === 0) redirect(withMessage("/partner/menu", "error", "Enter a change between -50% and +50%."));
  const categoryId = str(fd, "categoryId") || undefined;
  const items = await prisma.menuItem.findMany({ where: { restaurantId: restaurant.id, ...(categoryId ? { categoryId } : {}) } });
  if (!items.length) redirect(withMessage("/partner/menu", "error", "No dishes in that category."));
  await prisma.$transaction(items.map((m) => prisma.menuItem.update({ where: { id: m.id }, data: { price: Math.max(1, Math.round(m.price * (1 + pct / 100))) } })));
  await logActivity(user.id, "SETTINGS_CHANGED", "Restaurant", restaurant.id, `menu prices ${pct > 0 ? "+" : ""}${pct}% on ${items.length} dishes`);
  redirect(withMessage("/partner/menu", "ok", `${items.length} prices updated by ${pct > 0 ? "+" : ""}${pct}%. Existing pre-orders keep their original prices.`));
}
// ---- QR check-in. These return data to the scanner instead of redirecting. ----

const scanMethod = z.enum(["CAMERA", "IMAGE", "MANUAL"]);

export async function lookupPassAction(input: string, method: string): Promise<ScanResult> {
  const { user, restaurant } = await requirePartner();
  const m = scanMethod.safeParse(method);
  if (typeof input !== "string" || !m.success) return { state: "INVALID", booking: null, opensAt: null };
  return lookupPass(input, m.data, user, restaurant.id);
}

export async function confirmCheckInAction(reservationId: string, method: string): Promise<ScanResult & { done: boolean }> {
  const { user, restaurant } = await requirePartner();
  const m = scanMethod.safeParse(method);
  if (typeof reservationId !== "string" || !m.success) return { state: "INVALID", booking: null, opensAt: null, done: false };
  return confirmCheckIn(reservationId, m.data, user, restaurant.id);
}

/** Seats a checked-in party from the scanner. */
export async function seatFromScannerAction(reservationId: string): Promise<Result> {
  const { user, restaurant } = await requirePartner();
  if (typeof reservationId !== "string") return fail("Reservation not found.");
  const r = await setReservationStatus(reservationId, restaurant.id, "SEATED", user.id);
  if (r.ok) await logActivity(user.id, "RESERVATION_STATUS", "Reservation", reservationId, "marked seated");
  return r;
}

export async function checkInReservationAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const r = await confirmCheckIn(str(fd, "reservationId"), "MANUAL", user, restaurant.id);
  const message = r.done
    ? `${r.booking?.customer ?? "Guest"} checked in.`
    : r.state === "ALREADY_CHECKED_IN"
      ? "This guest is already checked in."
      : r.state === "TOO_EARLY"
        ? `Check-in opens ${r.opensAt}.`
        : r.state === "NOT_VERIFIED"
          ? "Check-in works once your restaurant is approved. You can still seat the guest."
        : "This booking can no longer be checked in.";
  redirect(withMessage(back(fd, "/partner"), r.done ? "ok" : "error", message));
}

export async function undoCheckInAction(fd: FormData) {
  const { user, restaurant } = await requirePartner();
  const r = await undoCheckIn(str(fd, "reservationId"), user, restaurant.id);
  redirect(withMessage(back(fd, "/partner"), r.ok ? "ok" : "error", r.ok ? "Check-in undone." : r.error));
}
