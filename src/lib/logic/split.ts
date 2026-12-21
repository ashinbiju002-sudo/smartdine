// FR-07 bill splitting. All amounts are whole rupees and every split sums exactly to the total.

/** Equal shares; the remainder is spread one rupee at a time over the first members. */
export function equalSplit(total: number, people: number): number[] {
  if (people <= 0) throw new Error("At least one person is required");
  if (total < 0 || !Number.isInteger(total)) throw new Error("Total must be a non-negative integer");
  const base = Math.floor(total / people);
  const remainder = total - base * people;
  return Array.from({ length: people }, (_, i) => base + (i < remainder ? 1 : 0));
}

/**
 * Item-based split: each member pays for their own items plus a proportional share of
 * tax/service. Largest-remainder rounding keeps the sum equal to `total`.
 */
export function itemSplit(memberSubtotals: Record<string, number>, total: number): Record<string, number> {
  const members = Object.keys(memberSubtotals);
  if (members.length === 0) return {};
  const subtotal = members.reduce((s, m) => s + memberSubtotals[m], 0);
  if (subtotal === 0) {
    const eq = equalSplit(total, members.length);
    return Object.fromEntries(members.map((m, i) => [m, eq[i]]));
  }
  const exact = members.map((m) => ({ m, value: (memberSubtotals[m] / subtotal) * total }));
  const floored = exact.map((e) => ({ m: e.m, value: Math.floor(e.value), frac: e.value - Math.floor(e.value) }));
  let leftover = total - floored.reduce((s, e) => s + e.value, 0);
  const order = [...floored].sort((a, b) => b.frac - a.frac || a.m.localeCompare(b.m));
  for (const e of order) {
    if (leftover <= 0) break;
    e.value += 1;
    leftover -= 1;
  }
  return Object.fromEntries(floored.map((e) => [e.m, e.value]));
}
