import { ItemIds } from '_utilities/Enums';
import { STACK_SIZE_LIMIT } from './IInventory';

// CAV-024 (architecture D2/D5): per-building-type starting goods — plain data
// keyed by building name, the same convention as CAV-022's slot-count config.
// Changing items or counts is a data edit, no logic change (AC-3). Only
// MainHouse is populated in this story; the mechanism supports the other
// catalogue types (follow-up stories decide their apply timing).

// Single-member literal union today — adding a building type = adding a
// literal (compile-enforced, mirrors CAV-022's name-keyed Record pattern).
export type StartingGoodsBuildingName = 'MainHouse';

// One entry = one future slot: distinct itemType, count 1..STACK_SIZE_LIMIT
// (one item type per slot — the CAV-022 slot model).
export interface StartingGoodsEntry {
  itemType: ItemIds;
  count: number;
}

// Provisional values (architecture D5): final quantities are a declared,
// non-blocking product-approval follow-up — tuning this table is a data edit.
export const STARTING_GOODS: Record<StartingGoodsBuildingName, StartingGoodsEntry[]> = {
  MainHouse: [
    { itemType: ItemIds.Wood, count: 20 },
    { itemType: ItemIds.Stone, count: 20 },
  ],
};

// Fail-safe: unknown name (plants, unconfigured types) → [] — those buildings
// start empty (AC-6), mirroring GetSlotCount's 0-slot fallback.
export function GetStartingGoods(name: string): StartingGoodsEntry[] {
  const entries: Record<string, StartingGoodsEntry[]> = STARTING_GOODS;
  return entries[name] || [];
}

// Pure validation (architecture D4) — returns an error message naming the
// broken rule, or null when the entries fit the building's slot capacity.
// The capacity check runs first: a config that cannot fit is reported as such
// regardless of its entry contents (AC-4 — caught, never silently truncated).
export function ValidateStartingGoods(entries: StartingGoodsEntry[], slotCount: number): string | null {
  if (entries.length > slotCount) {
    return `${entries.length} entries exceed the building's slot capacity (${slotCount}) — starting goods must fit without truncation`;
  }

  const seen = new Set<ItemIds>();
  for (const entry of entries) {
    if (seen.has(entry.itemType)) {
      return `duplicate itemType ${ItemIds[entry.itemType]} — one stack per item type`;
    }
    seen.add(entry.itemType);
  }

  for (const entry of entries) {
    if (entry.count < 1) {
      return `count for ${ItemIds[entry.itemType]} must be at least 1 (got ${entry.count})`;
    }
    if (entry.count > STACK_SIZE_LIMIT) {
      return `count for ${ItemIds[entry.itemType]} exceeds the stack size limit ${STACK_SIZE_LIMIT} (got ${entry.count})`;
    }
  }

  return null;
}
