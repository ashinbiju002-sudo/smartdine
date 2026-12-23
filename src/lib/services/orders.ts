// FR-09 Pre-order and Smart Serving Sequence.

import { settlePayments } from "./payments";
import type { Order } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { buildServingPlan, nextServingStatus } from "../logic/serving";
import { addMinutes } from "../logic/time";
import { priceLines } from "../logic/autopilot";
import { lockRow } from "../lock";
import { notify } from "../notify";
import { BusinessError, fail, ok, type Result } from "../result";
import { fmtTime } from "../format";

export interface OrderLineInput {
  menuItemId: string;
  quantity: number;
  customization?: string;
  memberName?: string;
}

export const DEFAULT_FIRST_SERVE_OFFSET_MIN = 10;

/**
 * Validates lines against the restaurant menu and creates the order with its serving plan. One open
 * pre-order per booking, solo or group; callers hold the reservation's row lock.
 */
export async function createOrderTx(
  tx: Tx,
  opts: {
    customerId: string;
    restaurantId: string;
    reservationId: string;
    groupId?: string;
    lines: OrderLineInput[];
    firstServeAt: Date;
  },
): Promise<Order> {
  const lines = opts.lines.filter((l) => l.quantity > 0);
  if (lines.length === 0) throw new BusinessError("Select at least one dish.");
  if (lines.some((l) => !Number.isInteger(l.quantity) || l.quantity > 20)) throw new BusinessError("Invalid quantity.");

  const existing = await tx.order.findFirst({ where: { reservationId: opts.reservationId, status: { in: ["CONFIRMED", "PREPARING"] } } });
  if (existing) throw new BusinessError("This reservation already has a pre-order. Cancel it first to change it.");

  const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: opts.restaurantId } });
  if (restaurant.status !== "APPROVED") throw new BusinessError("This restaurant is not taking pre-orders right now.");
  const items = await tx.menuItem.findMany({
    where: { id: { in: lines.map((l) => l.menuItemId) }, restaurantId: opts.restaurantId },
  });
  for (const l of lines) {
    const item = items.find((i) => i.id === l.menuItemId);
    if (!item) throw new BusinessError("A selected dish is not on this restaurant's menu.");
    if (!item.available || !item.preorderable) throw new BusinessError(`${item.name} cannot be pre-ordered right now.`);
  }
  const priced = lines.map((l) => ({ dish: items.find((i) => i.id === l.menuItemId)!, quantity: l.quantity }));
  const { subtotal, tax, service, total } = priceLines(priced, restaurant.taxRate, restaurant.serviceRate);

  const order = await tx.order.create({
    data: {
      customerId: opts.customerId,
      restaurantId: opts.restaurantId,
      reservationId: opts.reservationId,
      groupId: opts.groupId,
      subtotal,
      tax,
      service,
      total,
      targetServeAt: opts.firstServeAt,
      items: {
        create: lines.map((l) => ({
          menuItemId: l.menuItemId,
          quantity: l.quantity,
          unitPrice: items.find((i) => i.id === l.menuItemId)!.price,
          customization: (l.customization ?? "").slice(0, 120),
          memberName: l.memberName,
        })),
      },
    },
  });

  // Merge identical dishes for the kitchen view.
  const merged = new Map<string, { course: string; prepMinutes: number; name: string; quantity: number }>();
  for (const p of priced) {
    const m = merged.get(p.dish.id);
    if (m) m.quantity += p.quantity;
    else merged.set(p.dish.id, { course: p.dish.course, prepMinutes: p.dish.prepMinutes, name: p.dish.name, quantity: p.quantity });
  }
  const plan = buildServingPlan([...merged.values()], opts.firstServeAt);
  await tx.servingTask.createMany({
    data: plan.map((s) => ({
      orderId: order.id,
      course: s.course,
      label: s.label,
      prepMinutes: s.prepMinutes,
      targetServeAt: s.targetServeAt,
      suggestedStartAt: s.suggestedStartAt,
    })),
  });
  await notify(restaurant.ownerId, "ORDER", "New pre-order", `Pre-order of ${lines.length} item type(s); first course due ${fmtTime(opts.firstServeAt)}.`, "/partner", tx);
  return order;
}

export async function createPreorder(
  reservationId: string,
  customerId: string,
  lines: OrderLineInput[],
  firstServeAt: Date | null,
): Promise<Result<Order>> {
  try {
    const order = await prisma.$transaction(async (tx) => {
      // Row lock: a double tap cannot place two pre-orders, and a cancellation waits for this to finish.
      await lockRow(tx, "Reservation", reservationId);
      const res = await tx.reservation.findUnique({ where: { id: reservationId } });
      if (!res || res.customerId !== customerId) throw new BusinessError("Reservation not found.");
      if (res.status !== "CONFIRMED") throw new BusinessError("Pre-orders need a confirmed reservation.");
      if (res.startAt <= new Date()) throw new BusinessError("This reservation has already started.");
      const serveAt = firstServeAt ?? addMinutes(res.startAt, DEFAULT_FIRST_SERVE_OFFSET_MIN);
      if (serveAt < res.startAt || serveAt > res.endAt) {
        throw new BusinessError("The first course must be served during your reservation.");
      }
      return createOrderTx(tx, { customerId, restaurantId: res.restaurantId, reservationId, lines, firstServeAt: serveAt });
    });
    return ok(order);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    throw err;
  }
}

export async function cancelOrder(orderId: string, customerId: string): Promise<Result> {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { servingTasks: true, restaurant: true } });
  if (!order || order.customerId !== customerId) return fail("Order not found.");
  if (order.status !== "CONFIRMED" || order.servingTasks.some((t) => t.status !== "PENDING")) {
    return fail("The kitchen has started this order; please speak to the restaurant.");
  }
  // Conditional: if the kitchen started the order a moment ago, the cancel must not overwrite it.
  const changed = await prisma.order.updateMany({ where: { id: orderId, status: "CONFIRMED" }, data: { status: "CANCELLED" } });
  if (changed.count === 0) return fail("The kitchen has started this order; please speak to the restaurant.");
  await notify(order.restaurant.ownerId, "ORDER", "Pre-order cancelled", "A customer cancelled their pre-order.", "/partner");
  if (order.reservationId) await settlePayments(order.reservationId, "pre-order cancelled");
  return ok(undefined);
}

/** Staff advance a serving task one step, or override its start time. */
export async function updateServingTask(
  taskId: string,
  restaurantId: string,
  action: { type: "advance" } | { type: "override"; startAt: Date },
): Promise<Result> {
  const task = await prisma.servingTask.findUnique({ where: { id: taskId }, include: { order: true } });
  if (!task || task.order.restaurantId !== restaurantId) return fail("Task not found.");
  if (task.order.status === "CANCELLED") return fail("This order was cancelled.");

  if (action.type === "override") {
    await prisma.servingTask.update({ where: { id: taskId }, data: { overrideStartAt: action.startAt } });
    return ok(undefined);
  }
  const next = nextServingStatus(task.status);
  if (!next) return fail("This course has already been served.");
  const moved = await prisma.$transaction(async (tx) => {
    // Two courses finishing together must see each other, or the order would never become SERVED.
    await lockRow(tx, "Order", task.orderId);
    // Conditional: two staff tapping together move the course one step, and a cancelled order stays cancelled.
    const changed = await tx.servingTask.updateMany({ where: { id: taskId, status: task.status, order: { status: { not: "CANCELLED" } } }, data: { status: next } });
    if (changed.count === 0) return false;
    const tasks = await tx.servingTask.findMany({ where: { orderId: task.orderId } });
    const allServed = tasks.every((t) => t.status === "SERVED");
    const orderStatus = allServed ? "SERVED" : "PREPARING";
    if (orderStatus !== task.order.status) {
      await tx.order.update({ where: { id: task.orderId }, data: { status: orderStatus } });
    }
    if (next === "PREPARING" && task.order.status === "CONFIRMED") {
      await notify(task.order.customerId, "ORDER", "Kitchen started your order", `${task.label} is being prepared.`, task.order.reservationId ? `/reservations/${task.order.reservationId}` : "/dashboard", tx);
    }
    return true;
  });
  return moved ? ok(undefined) : fail("This course was just updated by someone else. Refresh and try again.");
}
