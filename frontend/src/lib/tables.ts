import type { DiningTableDTO } from "@/lib/types/domain";

/** Next free table number: one past the highest "T-NN" in use, so a removed table's number is never
 *  handed to two tables at once ("T-08" twice) however many tables were added or removed. */
export function nextTableNumber(tables: Pick<DiningTableDTO, "name">[]): string {
  const used = tables.map((t) => Number(/(\d+)\s*$/.exec(t.name)?.[1] ?? 0));
  return String(Math.max(0, ...used) + 1).padStart(2, "0");
}
