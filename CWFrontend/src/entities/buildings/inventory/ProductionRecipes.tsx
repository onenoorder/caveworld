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
// CAV-028: the Stoneworks runs at 45 s per stone and produces 4 bricks per
// stone - deliberately not the Woodworks timing;
// the shared pattern is the mechanism, per-building data is expected to
// differ.
export const SECONDS_PER_STONE = 45;
export const BRICKS_PER_STONE = 4;

// CAV-030 (architecture D1): the mine family's product-fixed numbers
// (user decision 2026-12-29, not provisional) - one Log consumed every
// 30 s, one Coal/Iron dripped every 10 s (3 ore per Log overall),
// production engaging only once the input holds 21+ Logs. Later balance
// tuning is a data edit; the shipped values are the specified ones.
export const SECONDS_PER_INPUT_MINE = 30;
export const OUTPUT_PER_INPUT_MINE = 3;
export const SECONDS_PER_OUTPUT_DRIP_MINE = 10;
export const MINE_START_THRESHOLD_LOGS = 21;

// CAV-032 (depletion): the story's product-fixed lifetime yield - a mine
// gives 1024 items over its whole life and then it is depleted. A lifetime
// counter (not an output-stock read: the 2 output slots hold only 128, the
// worker hauls continuously) is compared against this cap; later balance
// tuning is a data edit like its sibling constants above.
export const MINE_LIFETIME_OUTPUT = 1024;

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
  // CAV-030 (architecture D3): the two optional drip/threshold fields.
  // Absent = the burst behavior, exactly as shipped by CAV-027:
  //   - secondsPerDrip: when set, the Tick runs a 1-unit drip boundary
  //     every N seconds on ONE shared delta-accumulated clock beside the
  //     input boundary (the read seam defaults to secondsPerInput, the
  //     full-yield burst).
  //   - startThreshold: when above 1, production engages only once the
  //     input holds that many inputs (latch semantics: holds while the
  //     input is non-empty, re-arms after it empties); the read seam
  //     defaults to 1 so every existing entry keeps its exact behavior.
  secondsPerDrip?: number;
  startThreshold?: number;
}

// CAV-030: the single read seams for the optional fields - every consumer
// (Mine.Tick, OperateProductionGoal) goes through these, never an inline
// default, so the burst/threshold defaults live in exactly one place.
export function GetSecondsPerDrip(recipe: ProductionRecipe): number {
  return recipe.secondsPerDrip ?? recipe.secondsPerInput;
}

export function GetStartThreshold(recipe: ProductionRecipe): number {
  return recipe.startThreshold ?? 1;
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
  // CAV-030 (architecture D1): the mine family flips from inert to
  // productive through these two data entries alone - recipe presence is
  // the gate, so Goldmine/Crystalmine/Mithrilmine (no entry) stay inert
  // with zero code paths, and a future productive mine is one entry more.
  // Keys are the CONSTRUCTION names the mine constructors pass via super()
  // (lowercase second word - not the BuildingIds enum casing).
  // Product-fixed numbers (2026-12-29): 1 Log per 30 s, 1 ore per 10 s
  // drip (3 per Log), 21-Log start threshold, 1 input + 2 output slots.
  Coalmine: {
    inputItem: ItemIds.Log,
    outputItem: ItemIds.Coal,
    outputPerInput: OUTPUT_PER_INPUT_MINE,
    secondsPerInput: SECONDS_PER_INPUT_MINE,
    inputSlots: 1,
    outputSlots: 2,
    secondsPerDrip: SECONDS_PER_OUTPUT_DRIP_MINE,
    startThreshold: MINE_START_THRESHOLD_LOGS,
  },
  Ironmine: {
    inputItem: ItemIds.Log,
    outputItem: ItemIds.Iron,
    outputPerInput: OUTPUT_PER_INPUT_MINE,
    secondsPerInput: SECONDS_PER_INPUT_MINE,
    inputSlots: 1,
    outputSlots: 2,
    secondsPerDrip: SECONDS_PER_OUTPUT_DRIP_MINE,
    startThreshold: MINE_START_THRESHOLD_LOGS,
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
