"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { withMessage } from "@/lib/format";
import { confirmGroupOrder, createGroup, joinGroup, saveSelections, type Selection } from "@/lib/services/groups";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

export async function createGroupAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const r = await createGroup(user, str(fd, "restaurantId"), str(fd, "title"));
  if (!r.ok) redirect(withMessage("/groups", "error", r.error));
  redirect(withMessage(`/groups/${r.value}`, "ok", "Group created. Share the invite code with your friends."));
}

export async function joinGroupAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const r = await joinGroup(str(fd, "code"), user);
  if (!r.ok) redirect(withMessage("/groups", "error", r.error));
  redirect(withMessage(`/groups/${r.value}`, "ok", "You joined the group. Pick your dishes below."));
}

export async function saveSelectionsAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const code = str(fd, "code");
  const selections: Selection[] = [];
  for (const [key, value] of fd.entries()) {
    if (!key.startsWith("qty_")) continue;
    const quantity = Number(value);
    if (Number.isInteger(quantity) && quantity > 0) selections.push({ menuItemId: key.slice(4), quantity: Math.min(quantity, 10) });
  }
  const submit = str(fd, "intent") === "submit";
  const r = await saveSelections(code, user, selections, str(fd, "notes"), submit);
  redirect(withMessage(`/groups/${code}`, r.ok ? "ok" : "error", r.ok ? (submit ? "Choices submitted to the organizer." : "Draft saved.") : r.error));
}

export async function confirmGroupOrderAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const code = str(fd, "code");
  if (str(fd, "confirm") !== "on") redirect(withMessage(`/groups/${code}`, "error", "Please confirm the combined order and split."));
  const method = str(fd, "splitMethod") === "ITEM" ? "ITEM" : "EQUAL";
  const r = await confirmGroupOrder(code, user, str(fd, "reservationId"), method);
  redirect(withMessage(`/groups/${code}`, r.ok ? "ok" : "error", r.ok ? "Group pre-order placed and split finalised." : r.error));
}
