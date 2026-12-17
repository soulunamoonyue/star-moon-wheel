/**
 * Deterministic, serializable PRNG based on Mulberry32.
 */
export interface RngCursor {
  state: number;
}

export function createRngCursor(seed: number): RngCursor {
  const normalized = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return { state: normalized };
}

export function nextFloat(cursor: RngCursor): number {
  cursor.state = (cursor.state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(cursor.state ^ (cursor.state >>> 15), 1 | cursor.state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Inclusive integer in [min, max]. */
export function nextInt(cursor: RngCursor, min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.floor(nextFloat(cursor) * (max - min + 1));
}

export function pickOne<T>(cursor: RngCursor, items: readonly T[]): T {
  if (items.length === 0) {
    throw new Error('Cannot pickOne from an empty array');
  }
  const idx = nextInt(cursor, 0, items.length - 1);
  return items[idx];
}

export function weightedPick<T extends { weight: number }>(
  cursor: RngCursor,
  items: readonly T[],
): T {
  if (items.length === 0) {
    throw new Error('Cannot weightedPick from an empty array');
  }
  let total = 0;
  for (const item of items) {
    total += Math.max(0, item.weight);
  }
  if (total <= 0) {
    return items[0];
  }
  let roll = nextFloat(cursor) * total;
  for (const item of items) {
    roll -= Math.max(0, item.weight);
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}
