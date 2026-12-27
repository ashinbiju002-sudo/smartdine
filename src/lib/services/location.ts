import type { User } from "@prisma/client";
import { prisma } from "../db";
import { validPin } from "../logic/geo";
import { logActivity } from "../activity";
import { fail, ok, type Result } from "../result";
import { recordDetailsChange } from "./verification";

/** Saves a restaurant's map pin. Only its owner can: the owner is part of the update itself. */
export async function setRestaurantLocation(owner: User, restaurantId: string, lat: number | null, lng: number | null): Promise<Result> {
  if (lat === null || lng === null) return fail("Place the pin on the map, or enter both coordinates.");
  if (!validPin(lat, lng)) return fail("Those coordinates are not in India. Latitude is about 9.9 and longitude about 76.3 in Kochi.");
  const latitude = Number(lat.toFixed(6));
  const longitude = Number(lng.toFixed(6));
  const before = await prisma.restaurant.findFirst({ where: { id: restaurantId, ownerId: owner.id }, select: { latitude: true, longitude: true } });
  if (!before) return fail("Restaurant not found.");
  if (before.latitude === latitude && before.longitude === longitude) return ok(undefined);
  await prisma.$transaction([
    prisma.restaurant.updateMany({ where: { id: restaurantId, ownerId: owner.id }, data: { latitude, longitude } }),
    // The application keeps the same pin, so approving it later does not bring an old one back.
    prisma.partnerApplication.updateMany({ where: { restaurantId, ownerId: owner.id }, data: { latitude, longitude } }),
  ]);
  await logActivity(owner.id, "RESTAURANT_UPDATED", "Restaurant", restaurantId, "map location updated");
  await recordDetailsChange(owner, restaurantId, `map location changed from ${before.latitude === null ? "not set" : `${before.latitude}, ${before.longitude}`} to ${latitude}, ${longitude}`);
  return ok(undefined);
}
