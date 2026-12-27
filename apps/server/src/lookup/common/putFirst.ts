import type { LookupResult } from "./entries.ts";

/**
 * `result` with the entries at `first` before the others, both in the order
 * they had. Only the ones at `among` move, a segment's own, so that every
 * segment keeps its positions; all of them, without it.
 */
export const putFirst = (
  result: LookupResult,
  first: ReadonlyArray<number>,
  among: ReadonlyArray<number> = result.entries.map((_, i) => i),
): LookupResult => {
  const positions = [...among].sort((a, b) => a - b);
  const order = [
    ...positions.filter((i) => first.includes(i)),
    ...positions.filter((i) => !first.includes(i)),
  ];
  if (order.every((from, k) => from === positions[k])) return result;
  const entries = [...result.entries];
  positions.forEach((position, k) => {
    entries[position] = result.entries[order[k]!]!;
  });
  return { ...result, entries };
};
