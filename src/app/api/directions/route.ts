import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { clientIp } from "@/lib/clientIp";
import { sameOrigin } from "@/lib/sameOrigin";
import { recordAttempt } from "@/lib/rateLimit";
import { distanceM, mapPoint, validPin } from "@/lib/logic/geo";
import { directionsConfigured, findRoute, type RouteError } from "@/lib/services/directions";

const MAX_KM = 300;
const Body = z.object({ restaurantId: z.string().min(1).max(40), mode: z.enum(["drive", "walk"]), from: z.object({ lat: z.number(), lng: z.number() }) });

const STATUS: Record<RouteError, number> = { not_configured: 503, busy: 429, no_route: 422, unavailable: 502 };
const TEXT: Record<RouteError, string> = {
  not_configured: "Routes inside SmartDine are not switched on yet. You can still open Google Maps.",
  busy: "The route service is busy. Try again in a minute, or open Google Maps.",
  no_route: "No route was found from your starting point. Try the other travel mode, or open Google Maps.",
  unavailable: "The route service did not answer. Try again, or open Google Maps.",
};
const refuse = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/** A route to a listed restaurant. The destination comes from the database, so this cannot be used as a general routing proxy. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return refuse("Not allowed.", 403);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success || !validPin(body.data.from.lat, body.data.from.lng)) return refuse("That starting point is outside the area we cover.", 400);
  if (!directionsConfigured()) return refuse(TEXT.not_configured, STATUS.not_configured);
  if ((await recordAttempt(`directions:${await clientIp()}`, 30, 600_000)).limited) return refuse("You have asked for many routes. Try again in a few minutes.", 429);

  const { from, mode, restaurantId } = body.data;
  const r = await prisma.restaurant.findFirst({ where: { id: restaurantId, status: "APPROVED" }, select: { latitude: true, longitude: true, area: true } });
  const to = r && mapPoint(r);
  if (!to) return refuse("This restaurant is not on the map.", 404);
  if (distanceM(from, to) > MAX_KM * 1000) return refuse(`That is more than ${MAX_KM} km away. Open Google Maps for a trip this long.`, 422);

  const found = await findRoute(from, to, mode);
  if (!found.ok) return refuse(TEXT[found.error], STATUS[found.error]);
  return NextResponse.json({ ...found.route, exact: to.exact }, { headers: { "Cache-Control": "no-store" } });
}
