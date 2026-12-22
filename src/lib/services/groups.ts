// FR-07 Group Dining Planner.

import crypto from "node:crypto";
import type { GroupMember, MenuItem, User } from "@prisma/client";
import { z } from "zod";
import { prisma, type Tx } from "../db";
import { equalSplit, itemSplit } from "../logic/split";
import { priceLines } from "../logic/autopilot";
import { addMinutes } from "../logic/time";
import { lockRow, withLock } from "../lock";
import { notify } from "../notify";
import { BusinessError, fail, ok, type Result } from "../result";
import { createOrderTx, DEFAULT_FIRST_SERVE_OFFSET_MIN } from "./orders";

const selectionSchema = z.array(z.object({ menuItemId: z.string(), quantity: z.number().int().min(1).max(10) })).max(30);
export type Selection = z.infer<typeof selectionSchema>[number];

export function parseSelections(json: string): Selection[] {
  try {
    const parsed = selectionSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function newCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export async function createGroup(organizer: User, restaurantId: string, title: string): Promise<Result<string>> {
  const r = await prisma.restaurant.findUnique({ where: { id: restaurantId } });
  if (!r || r.status !== "APPROVED") return fail("Choose an approved restaurant.");
  const cleanTitle = title.trim().slice(0, 60) || `Dinner at ${r.name}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode();
    const clash = await prisma.groupSession.findUnique({ where: { code } });
    if (clash) continue;
    const g = await prisma.groupSession.create({
      data: {
        code,
        organizerId: organizer.id,
        restaurantId,
        title: cleanTitle,
        members: { create: { userId: organizer.id, displayName: organizer.name } },
      },
    });
    return ok(g.code);
  }
  return fail("Could not create a group code. Please try again.");
}

/** Member names key the consolidated order and the split, so two people called "Anu" become "Anu" and "Anu (2)". */
function uniqueName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  let n = 2;
  while (taken.includes(`${name} (${n})`)) n++;
  return `${name} (${n})`;
}

export async function joinGroup(code: string, user: User): Promise<Result<string>> {
  // One join at a time per group: a double tap joins once, and two people cannot get the same name.
  return withLock(`group:${code.trim().toUpperCase()}`, (tx) => joinGroupOnce(tx, code, user));
}

async function joinGroupOnce(tx: Tx, code: string, user: User): Promise<Result<string>> {
  const g = await tx.groupSession.findUnique({ where: { code: code.trim().toUpperCase() }, include: { members: true } });
  if (!g) return fail("No group found with that code.");
  const already = g.members.some((m) => m.userId === user.id);
  if (already) return ok(g.code);
  if (g.status !== "OPEN") return fail("This group is no longer accepting members.");
  await tx.groupMember.create({
    data: { groupId: g.id, userId: user.id, displayName: uniqueName(user.name, g.members.map((m) => m.displayName)) },
  });
  if (g.organizerId !== user.id) {
    await notify(g.organizerId, "GROUP", "Member joined", `${user.name} joined "${g.title}".`, `/groups/${g.code}`, tx);
  }
  return ok(g.code);
}

export async function saveSelections(
  code: string,
  user: User,
  selections: Selection[],
  notes: string,
  submit: boolean,
): Promise<Result> {
  const g = await prisma.groupSession.findUnique({ where: { code }, include: { members: true } });
  if (!g) return fail("Group not found.");
  if (g.status !== "OPEN") return fail("The organizer has already placed the order.");
  const member = g.members.find((m) => m.userId === user.id);
  if (!member) return fail("Join the group first.");
  const valid = await prisma.menuItem.findMany({
    where: { id: { in: selections.map((s) => s.menuItemId) }, restaurantId: g.restaurantId, available: true, preorderable: true },
    select: { id: true },
  });
  const cleaned = selections.filter((s) => valid.some((v) => v.id === s.menuItemId));
  if (submit && cleaned.length === 0) return fail("Pick at least one dish before submitting.");
  await prisma.groupMember.update({
    where: { id: member.id },
    data: { selections: JSON.stringify(cleaned), notes: notes.slice(0, 200), submitted: submit },
  });
  return ok(undefined);
}

export interface ConsolidatedLine {
  item: MenuItem;
  quantity: number;
  members: string[];
}

export function consolidate(members: GroupMember[], menu: MenuItem[]) {
  const lines = new Map<string, ConsolidatedLine>();
  const memberSubtotals: Record<string, number> = {};
  for (const m of members) {
    memberSubtotals[m.displayName] = 0;
    for (const s of parseSelections(m.selections)) {
      const item = menu.find((i) => i.id === s.menuItemId);
      if (!item) continue;
      memberSubtotals[m.displayName] += item.price * s.quantity;
      const line = lines.get(item.id) ?? { item, quantity: 0, members: [] };
      line.quantity += s.quantity;
      if (!line.members.includes(m.displayName)) line.members.push(m.displayName);
      lines.set(item.id, line);
    }
  }
  return { lines: [...lines.values()], memberSubtotals };
}

export function computeSplit(
  method: string,
  memberSubtotals: Record<string, number>,
  taxRate: number,
  serviceRate: number,
) {
  const members = Object.keys(memberSubtotals);
  const priced = priceLines(
    members.map((m) => ({ dish: { price: memberSubtotals[m] }, quantity: 1 })),
    taxRate,
    serviceRate,
  );
  if (members.length === 0) return { ...priced, shares: {} as Record<string, number> };
  const shares =
    method === "ITEM"
      ? itemSplit(memberSubtotals, priced.total)
      : Object.fromEntries(equalSplit(priced.total, members.length).map((v, i) => [members[i], v]));
  return { ...priced, shares };
}

/** Organizer confirms: submits the combined pre-order against their reservation and fixes the split method. */
export async function confirmGroupOrder(
  code: string,
  organizer: User,
  reservationId: string,
  splitMethod: "EQUAL" | "ITEM",
): Promise<Result> {
  try {
    await prisma.$transaction(async (tx) => {
      // Row locks: a second tap waits, then sees the group already ordered or the booking cancelled.
      const found = await tx.groupSession.findUnique({ where: { code }, select: { id: true } });
      if (found) await lockRow(tx, "GroupSession", found.id);
      await lockRow(tx, "Reservation", reservationId);
      const g = await tx.groupSession.findUnique({ where: { code }, include: { members: true } });
      if (!g || g.organizerId !== organizer.id) throw new BusinessError("Only the organizer can place the group order.");
      if (g.status !== "OPEN") throw new BusinessError("The group order was already placed.");
      const submitted = g.members.filter((m) => m.submitted);
      if (submitted.length === 0) throw new BusinessError("No member has submitted their choices yet.");
      const res = await tx.reservation.findUnique({ where: { id: reservationId } });
      if (!res || res.customerId !== organizer.id || res.restaurantId !== g.restaurantId || res.status !== "CONFIRMED") {
        throw new BusinessError("Choose one of your confirmed reservations at this restaurant.");
      }
      if (res.startAt <= new Date()) throw new BusinessError("That reservation has already started.");
      const lines = submitted.flatMap((m) =>
        parseSelections(m.selections).map((s) => ({ menuItemId: s.menuItemId, quantity: s.quantity, memberName: m.displayName })),
      );
      await createOrderTx(tx, {
        customerId: organizer.id,
        restaurantId: g.restaurantId,
        reservationId,
        groupId: g.id,
        lines,
        firstServeAt: addMinutes(res.startAt, DEFAULT_FIRST_SERVE_OFFSET_MIN),
      });
      await tx.groupSession.update({ where: { id: g.id }, data: { status: "ORDERED", splitMethod, reservationId } });
      for (const m of g.members) {
        if (m.userId !== organizer.id) {
          await notify(m.userId, "GROUP", "Group order placed", `${organizer.name} placed the order for "${g.title}". View your share.`, `/groups/${g.code}`, tx);
        }
      }
    });
    return ok(undefined);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    throw err;
  }
}
