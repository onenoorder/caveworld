import { ItemIds } from '_utilities/Enums';
import { STACK_SIZE_LIMIT } from './IInventory';

// CAV-024 (architecture D2/D5): per-building-type starting goods — plain data
// keyed by building name, the same convention as CAV-022's slot-count config.
// Changing items or counts is a data edit, no logic change (AC-3). Only
// MainHouse is populated; the mechanism supports other catalogue types.

// Single-member literal union today — adding a building type = adding a
// literal (compile-enforced, mirrors CAV-022's name-keyed Record pattern).
export type StartingGoodsBuildingName = 'MainHouse';

// One entry = one item type and total quantity. Quantities may span multiple
// inventory slots, while a type appears only once in the table.
export interface StartingGoodsEntry {
  itemType: ItemIds;
  count: number;
}

// CAV-027: the game starts with 128 Bamboo, 32 Stone, 64 Logs, and 40 Planks.
// CAV-040 (owner tuning): + 32 Brick — the MainHouse boot stock also includes
// bricks (one extra slot; 32 fits a single 64-stack).
export const STARTING_GOODS: Record<StartingGoodsBuildingName, StartingGoodsEntry[]> = {
  MainHouse: [
    { itemType: ItemIds.Bamboo, count: 128 },
    { itemType: ItemIds.Stone, count: 32 },
    { itemType: ItemIds.Log, count: 64 },
    { itemType: ItemIds.Planks, count: 40 },
    { itemType: ItemIds.Brick, count: 32 },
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
  const requiredSlots = entries.reduce(
    (slots, entry) => slots + Math.ceil(Math.max(entry.count, 0) / STACK_SIZE_LIMIT),
    0
  );
  if (requiredSlots > slotCount) {
    return `${requiredSlots} stacks exceed the building's slot capacity (${slotCount}) — starting goods must fit without truncation`;
  }

  const seen = new Set<ItemIds>();
  for (const entry of entries) {
    if (seen.has(entry.itemType)) {
      return `duplicate itemType ${ItemIds[entry.itemType]} — one entry per item type`;
    }
    seen.add(entry.itemType);
  }

  for (const entry of entries) {
    if (entry.count < 1) {
      return `count for ${ItemIds[entry.itemType]} must be at least 1 (got ${entry.count})`;
    }
  }

  return null;
}
