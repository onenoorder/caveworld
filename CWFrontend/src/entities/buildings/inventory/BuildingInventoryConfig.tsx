// CAV-022 (architecture D2): per-building-type slot counts. Plain data keyed
// by the construction-type names the concrete constructors pass via super()
// ('TinyHouse', 'Woodworks', ...). Changing a number is a data edit — no logic
// change (AC-2). Product-approved numbers are follow-up stories; these values
// are provisional.

// CAV-027 (architecture D4): the Woodworks slot layout moved into its
// production recipe (ProductionRecipes.tsx) — GetSlotCount below consults the
// recipe first, so this module keeps only the plain-count buildings.
// CAV-028 (architecture D1): the Stoneworks follows - its 2 input + 2 output
// layout resolves through the recipe; the plain table loses its row.

import { GetProductionRecipe, GetInputSlotCount } from './ProductionRecipes';

// The 19 construction catalogue names (plants are deliberately absent).
// The Woodworks, Stoneworks, and Steelworks stay in the union: their slot
// counts still resolve by name, through the recipes instead of the count
// table (CAV-031 — the legacy Steelworks row leaves the table, the
// single-source-of-truth precedent).
export type InventoryBuildingName =
  'MainHouse' | 'TinyHouse' | 'SmallHouse' | 'MediumHouse' | 'BigHouse' | 'HugeHouse'
  | 'SmallStorageHouse' | 'MediumStorageHouse' | 'BigStorageHouse'
  | 'Woodworks' | 'Stoneworks' | 'Steelworks' | 'Waterworks' | 'ToolFactory'
  | 'CogwheelFactory' | 'FoodFactory' | 'CharcoalBurner' | 'Laboratory' | 'CrystalLoadingstation';

export const BUILDING_SLOT_COUNTS: Record<Exclude<InventoryBuildingName, 'Woodworks' | 'Stoneworks' | 'Steelworks'>, number> = {
  MainHouse: 10,
  TinyHouse: 2,
  SmallHouse: 4,
  MediumHouse: 6,
  BigHouse: 8,
  HugeHouse: 10,
  SmallStorageHouse: 12,
  MediumStorageHouse: 24,
  BigStorageHouse: 48,
  Waterworks: 8,
  ToolFactory: 8,
  CogwheelFactory: 8,
  FoodFactory: 8,
  CharcoalBurner: 8,
  Laboratory: 8,
  CrystalLoadingstation: 8,
};

// Unknown name (plants, future unconfigured types) resolves to 0 slots —
// fail-safe: the building exists but can never hold stock.
// CAV-027 (architecture D4): a production building resolves through its
// recipe (inputSlots + outputSlots) before this table is consulted.
export function GetSlotCount(name: string): number {
  const recipe = GetProductionRecipe(name);
  if (recipe) {
    // CAV-031 (architecture D2): input slots resolve through the recipe's
    // input shape - one slot per multi-input entry, the legacy inputSlots
    // count otherwise; plus the output slots either way.
    return GetInputSlotCount(recipe) + recipe.outputSlots;
  }
  const counts: Record<string, number> = BUILDING_SLOT_COUNTS;
  return counts[name] || 0;
}
