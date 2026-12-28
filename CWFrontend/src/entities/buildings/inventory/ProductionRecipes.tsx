import { ItemIds } from '_utilities/Enums';

// CAV-027 (architecture D4): production-recipe config — pure data, the
// ConstructionGoodsConfig pattern (plain-data constants + name-keyed record +
// fail-safe getters, no services, no Three.js). The first entry is the
// Woodworks; follow-up factory stories add one data entry each and clone the
// Tick/goal shape — no shared-code change.
//
// Tunable plain-data constants (story AC-1..AC-8): one worker, 30 s per log,
// 4 planks per log, and a bounded idle repoll for the worker's wait states.
export const PRODUCTION_WORKER_LIMIT = 1;
export const SECONDS_PER_LOG = 30;
export const PLANKS_PER_LOG = 4;
export const PRODUCTION_WAIT_REPOLL_SECONDS = 2;
// CAV-028 (Q2 resolved): the Stoneworks runs the user's own numbers - 45 s
// per stone, 1 brick per stone - deliberately not the Woodworks precedent;
// the shared pattern is the mechanism, per-building data is expected to
// differ.
export const SECONDS_PER_STONE = 45;
export const BRICKS_PER_STONE = 1;

// One recipe: what a production building consumes and produces, how long one
// input takes, and how its slots are laid out (input slots first, then output
// slots — the panel's row order).
export interface ProductionRecipe {
  inputItem: ItemIds;
  outputItem: ItemIds;
  outputPerInput: number;
  secondsPerInput: number;
  inputSlots: number;
  outputSlots: number;
}

// The Woodworks recipe — the story's fixed numbers live only here (AC-8:
// 2 input + 2 output slots replace the provisional 8; GetSlotCount consults
// this entry — the legacy BuildingInventoryConfig record is gone). Exported
// like the sibling config records (BUILDING_SLOT_COUNTS, TIER_GOODS_QUANTITIES):
// plain data, manipulable by test fixtures.
export const PRODUCTION_RECIPES: Record<string, ProductionRecipe> = {
  Woodworks: {
    inputItem: ItemIds.Log,
    outputItem: ItemIds.Planks,
    outputPerInput: PLANKS_PER_LOG,
    secondsPerInput: SECONDS_PER_LOG,
    inputSlots: 2,
    outputSlots: 2,
  },
  // CAV-028: the second production building - Stone in, Brick out, the 2
  // input + 2 output slot layout the story demands ("like woodworks"). With
  // this entry: GetSlotCount('Stoneworks') = 4, GetSlotAllowedKinds returns
  // [Stone, Stone, Brick, Brick], and the legacy Stoneworks row leaves
  // BUILDING_SLOT_COUNTS (single source of truth - the Woodworks precedent).
  Stoneworks: {
    inputItem: ItemIds.Stone,
    outputItem: ItemIds.Brick,
    outputPerInput: BRICKS_PER_STONE,
    secondsPerInput: SECONDS_PER_STONE,
    inputSlots: 2,
    outputSlots: 2,
  },
};

// Fail-safe: unknown name (storages, houses, plants, mines) → null — those
// buildings keep plain inventories, mirroring GetSlotCount's 0-slot fallback.
export function GetProductionRecipe(name: string): ProductionRecipe | null {
  const recipes: Record<string, ProductionRecipe> = PRODUCTION_RECIPES;
  return recipes[name] || null;
}

// Slot layout projection (architecture D4): rows 0..inputSlots-1 accept the
// input kind, rows inputSlots..inputSlots+outputSlots-1 accept the output
// kind. Unknown name → undefined — the ungated any-kind inventory behavior.
export function GetSlotAllowedKinds(name: string): (ItemIds | null)[] | undefined {
  const recipe = GetProductionRecipe(name);
  if (!recipe) {
    return undefined;
  }

  const kinds: (ItemIds | null)[] = [];
  for (let i = 0; i < recipe.inputSlots; i++) {
    kinds.push(recipe.inputItem);
  }
  for (let i = 0; i < recipe.outputSlots; i++) {
    kinds.push(recipe.outputItem);
  }
  return kinds;
}
