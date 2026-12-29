import { prisma } from "@/lib/db";

// Words that say nothing about a restaurant. Without this, "biryani in kochi" would have to match "in".
const FILLER = new Set(["a", "an", "and", "at", "for", "in", "near", "of", "place", "places", "restaurant", "restaurants", "the", "with"]);
const MAX_WORDS = 8;
/** Lowest trigram similarity that counts as a misspelling: "biriyani" finds "biryani". */
const TYPO_THRESHOLD = 0.45;
/** Shorter words have too few trigrams to tell a typo from a different word. */
const TYPO_MIN_LENGTH = 4;

export function searchWords(q: string): string[] {
  const words = [...new Set(q.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean))];
  const useful = words.filter((w) => !FILLER.has(w));
  return (useful.length ? useful : words).slice(0, MAX_WORDS);
}

/**
 * Listed restaurants matching a typed query, as id to relevance (higher is better). Every word must match the
 * name, a cuisine, an available dish, the area, the address or the description. Misspellings count everywhere
 * except in the address and description, where long text would match by accident.
 */
export async function searchRestaurants(q: string): Promise<Map<string, number>> {
  const words = searchWords(q);
  if (!words.length) return new Map();
  const phrase = q.toLowerCase().trim();
  try {
    const rows = await prisma.$queryRaw<{ id: string; score: number }[]>`
      WITH word AS (SELECT unnest(${words}::text[]) AS w),
      field AS (
        SELECT "id", lower("name") AS txt, 1.0 AS weight, true AS typos FROM "Restaurant" WHERE "status" = 'APPROVED'
        UNION ALL SELECT "id", lower("cuisines"), 0.9, true FROM "Restaurant" WHERE "status" = 'APPROVED'
        UNION ALL SELECT "id", lower("area"), 0.7, true FROM "Restaurant" WHERE "status" = 'APPROVED'
        UNION ALL SELECT "id", lower("address"), 0.5, false FROM "Restaurant" WHERE "status" = 'APPROVED'
        UNION ALL SELECT "id", lower("description"), 0.4, false FROM "Restaurant" WHERE "status" = 'APPROVED'
        UNION ALL SELECT r."id", lower(m."name"), 0.8, true
          FROM "MenuItem" m JOIN "Restaurant" r ON r."id" = m."restaurantId"
          WHERE r."status" = 'APPROVED' AND m."available"
      ),
      hit AS (
        SELECT f."id", word.w, f.weight * CASE
            WHEN strpos(f.txt, word.w) > 0 THEN 1
            WHEN f.typos AND length(word.w) >= ${TYPO_MIN_LENGTH}::int THEN word_similarity(word.w, f.txt) * 0.8
            ELSE 0 END AS score
        FROM field f CROSS JOIN word
        WHERE strpos(f.txt, word.w) > 0
          OR (f.typos AND length(word.w) >= ${TYPO_MIN_LENGTH}::int AND word_similarity(word.w, f.txt) >= ${TYPO_THRESHOLD}::float8)
      ),
      best AS (SELECT "id", w, max(score) AS score FROM hit GROUP BY "id", w),
      -- "masala dosa" as one dish beats a masala tea and a plain dosa
      whole AS (SELECT "id", max(weight) AS score FROM field WHERE strpos(txt, ${phrase}::text) > 0 GROUP BY "id")
      SELECT b."id", (sum(b.score) / ${words.length}::int + coalesce(max(whole.score), 0))::float8 AS score
      FROM best b LEFT JOIN whole ON whole."id" = b."id"
      GROUP BY b."id"
      HAVING count(*) = ${words.length}::int`;
    return new Map(rows.map((r) => [r.id, r.score]));
  } catch (err) {
    // Most likely pg_trgm is not installed yet. Plain matching keeps the page working.
    console.error("Restaurant search fell back to plain matching", err instanceof Error ? err.name : "unknown error");
    const has = (w: string) => ({ contains: w.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const });
    const rows = await prisma.restaurant.findMany({
      where: {
        status: "APPROVED",
        AND: words.map((w) => ({
          OR: [{ name: has(w) }, { cuisines: has(w) }, { area: has(w) }, { address: has(w) }, { description: has(w) }, { menuItems: { some: { available: true, name: has(w) } } }],
        })),
      },
      select: { id: true },
    });
    return new Map(rows.map((r) => [r.id, 0]));
  }
}
