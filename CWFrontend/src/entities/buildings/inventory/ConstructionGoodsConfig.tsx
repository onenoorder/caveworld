import { ItemIds } from '_utilities/Enums';
import { IInventory, STACK_SIZE_LIMIT } from './IInventory';

// CAV-023 (architecture D1): goods-requirements config — one pure data module,
// the BUILDING_SLOT_COUNTS pattern (BuildingInventoryConfig.tsx). All
// product-tunable values live here as data edits: the type→tier mapping, the
// tier quantities, and the per-tile stair material. No services, no Three.js —
// the module imports only ItemIds and the inventory types.
//
// Approved formulas (story AC-4):
//   - stairs: 1 Bamboo per stair tile (STAIR_TILE_GOODS — total scales with
//     the tile count; the builder carries it himself, no staging host);
//   - buildings: scaffolding Bamboo = SCAFFOLD_BAMBOO_PER_CELL per cell
//     (CAV-041: 4 — was width × height at 1/cell; computed, never a table
//     entry), SCAFFOLD_REFUND_BAMBOO_PER_CELL per cell (2) refunded as
//     carried goods when the scaffolding is removed (was half);
//   - tier materials: small = Bamboo + Stone, bigger = + Planks, biggest
//     = + Steel. (CAV-027 D1: the former Wood line is now Planks — same
//     numeric id 0; construction consumes the processed good.)
//   - mines (CAV-029): six Logs per mine — MINE_GOODS, no scaffolding
//     Bamboo line (mines build without scaffolding);
//   - steel mines (CAV-039): Crystalmine/Mithrilmine cost six Steel
//     instead - the per-mine resolution below.
//   - exact overrides (CAV-040): EXACT_GOODS_REQUIREMENTS names the buildings
//     whose cost is a flat fixed list - Woodworks, Stoneworks, Steelworks at
//     16 Planks + 12 Bricks each - checked before the tier lookup, no
//     scaffolding merge.

export interface GoodsRequirement {
  itemType: ItemIds;
  count: number;
}

export type SizeTier = 'small' | 'bigger' | 'biggest';

// The 18 player-placeable construction names that require goods. MainHouse
// (born built, boot-spawned) and the plants are deliberately absent —
// unconfigured names resolve to zero requirements (the GetSlotCount
// fail-safe), so those types behave exactly as before this story. The 5
// mine names resolve through MINE_GOODS below (CAV-029).
export type ConstructionGoodsName =
  'TinyHouse' | 'SmallHouse' | 'MediumHouse' | 'BigHouse' | 'HugeHouse'
  | 'SmallStorageHouse' | 'MediumStorageHouse' | 'BigStorageHouse'
  | 'Woodworks' | 'Stoneworks' | 'Steelworks' | 'Waterworks' | 'ToolFactory'
  | 'CogwheelFactory' | 'FoodFactory' | 'CharcoalBurner' | 'Laboratory' | 'CrystalLoadingstation';

// CAV-029: every mine costs six logs. The keys are the concrete mine instance
// names (Mine subclasses — lowercase second word: 'Coalmine', NOT the
// BuildingIds 'CoalMine' casing); a future mine is added here as a data edit.
const MINE_GOODS_NAMES: Record<string, true> = {
  Coalmine: true,
  Crystalmine: true,
  Goldmine: true,
  Ironmine: true,
  Mithrilmine: true,
};

// The mine requirement itself (CAV-029): one line item, six Logs. Tunable —
// changing the count is a data edit, no logic change.
export const MINE_GOODS: GoodsRequirement = { itemType: ItemIds.Log, count: 6 };

// CAV-039: the steel mines' requirement - six Steel per mine, the same shape
// as MINE_GOODS (one line item, no scaffolding). Tunable the same way.
export const STEEL_MINE_GOODS: GoodsRequirement = { itemType: ItemIds.Steel, count: 6 };

// CAV-039: these mine names resolve to STEEL_MINE_GOODS instead of
// MINE_GOODS; every other MINE_GOODS_NAMES member (the Coalmine/Ironmine/
// Goldmine trio) keeps six Logs. The keys are the concrete mine instance
// names (lowercase second word: 'Crystalmine', NOT the BuildingIds
// 'CrystalMine' casing); a future steel mine is added here as a data edit.
const STEEL_MINE_GOODS_NAMES: Record<string, true> = {
  Crystalmine: true,
  Mithrilmine: true,
};

// Tunable data edit (AC-4): which tier each placeable construction belongs to.
export const BUILDING_SIZE_TIERS: Record<ConstructionGoodsName, SizeTier> = {
  TinyHouse: 'small',
  SmallHouse: 'small',
  SmallStorageHouse: 'small',
  MediumHouse: 'bigger',
  MediumStorageHouse: 'bigger',
  Woodworks: 'bigger',
  Stoneworks: 'bigger',
  Waterworks: 'bigger',
  CharcoalBurner: 'bigger',
  FoodFactory: 'bigger',
  BigHouse: 'biggest',
  BigStorageHouse: 'biggest',
  HugeHouse: 'biggest',
  Steelworks: 'biggest',
  ToolFactory: 'biggest',
  CogwheelFactory: 'biggest',
  Laboratory: 'biggest',
  CrystalLoadingstation: 'biggest',
};

// Tunable data edit (AC-4): how much of each good a tier needs. Provisional
// values — changing a number is a data edit, no logic change. The Bamboo line
// is the tier's own Bamboo (walls/floors); the scaffolding Bamboo (4 per
// cell, CAV-041) is summed on top of it by GetBuildingGoodsRequirements.
export const TIER_GOODS_QUANTITIES: Record<SizeTier, GoodsRequirement[]> = {
  small: [
    { itemType: ItemIds.Bamboo, count: 4 },
    { itemType: ItemIds.Stone, count: 4 },
  ],
  bigger: [
    { itemType: ItemIds.Bamboo, count: 6 },
    { itemType: ItemIds.Stone, count: 6 },
    { itemType: ItemIds.Planks, count: 6 },
  ],
  biggest: [
    { itemType: ItemIds.Bamboo, count: 10 },
    { itemType: ItemIds.Stone, count: 10 },
    { itemType: ItemIds.Planks, count: 10 },
    { itemType: ItemIds.Steel, count: 10 },
  ],
};

// CAV-040 (owner tuning): per-building exact requirements. An entry here
// resolves that building's cost to exactly this list - checked in
// GetBuildingGoodsRequirements before the tier lookup, no scaffolding Bamboo
// merge. Re-pointing a name or its numbers is a data edit, no logic change.
export const EXACT_GOODS_REQUIREMENTS: Partial<Record<ConstructionGoodsName, GoodsRequirement[]>> = {
  Woodworks: [
    { itemType: ItemIds.Planks, count: 16 },
    { itemType: ItemIds.Brick, count: 12 },
  ],
  Stoneworks: [
    { itemType: ItemIds.Planks, count: 16 },
    { itemType: ItemIds.Brick, count: 12 },
  ],
  Steelworks: [
    { itemType: ItemIds.Planks, count: 16 },
    { itemType: ItemIds.Brick, count: 12 },
  ],
};

// The single source of the stair material identity (architecture D7): one
// Bamboo per stair tile. A data edit here re-points the stair supply chain.
export const STAIR_TILE_GOODS: GoodsRequirement = { itemType: ItemIds.Bamboo, count: 1 };

// CAV-041: the single source of the scaffolding economics. The scaffold cost
// is 4 Bamboo per building cell (was 1/cell) and its deconstruct refund is
// 2 Bamboo per cell (was floor(w×h / 2)); the 50% charge-to-refund ratio is
// intentionally preserved. BuildingConstructionJob (staging gate +
// consumption) and DeconstructScaffoldingGoal (refund quota) must read these
// constants so the requirement/consumption/refund math can never diverge.
export const SCAFFOLD_BAMBOO_PER_CELL = 4;
export const SCAFFOLD_REFUND_BAMBOO_PER_CELL = 2;

// Requirements for one construction site: scaffolding Bamboo (per-cell rate
// × width × height) merged with the tier list (Bamboo counts summed into one line item, tier
// order preserved after it). Unknown/unconfigured name → [] → no prep job, no
// gate — behavior identical to the pre-story code (fail-safe, AC-4). The 5
// mine names short-circuit here (CAV-029): the two steel mines to six Steel
// (CAV-039), the trio to six Logs — no scaffolding line either way.
export function GetBuildingGoodsRequirements(name: string, width: number, height: number): GoodsRequirement[] {
  // CAV-029: mines short-circuit here — MINE_GOODS only, no scaffolding
  // Bamboo line, no tier merge.
  if (MINE_GOODS_NAMES[name]) {
    // CAV-039: the steel mines resolve their own requirement (6 Steel);
    // the rest of the family keeps MINE_GOODS (6 Logs).
    if (STEEL_MINE_GOODS_NAMES[name]) {
      return [{ itemType: STEEL_MINE_GOODS.itemType, count: STEEL_MINE_GOODS.count }];
    }
    return [{ itemType: MINE_GOODS.itemType, count: MINE_GOODS.count }];
  }
  // CAV-040: exact overrides short-circuit here - flat fixed list, no
  // scaffolding Bamboo line, no tier merge. Copies are returned so callers
  // cannot mutate the config data.
  const exact = (EXACT_GOODS_REQUIREMENTS as Record<string, GoodsRequirement[] | undefined>)[name];
  if (exact) {
    return exact.map(goods => ({ itemType: goods.itemType, count: goods.count }));
  }
  const tier = (BUILDING_SIZE_TIERS as Record<string, SizeTier | undefined>)[name];
  if (!tier) {
    return [];
  }

  let bambooTotal = SCAFFOLD_BAMBOO_PER_CELL * width * height;
  const requirements: GoodsRequirement[] = [];

  for (const goods of TIER_GOODS_QUANTITIES[tier]) {
    if (goods.itemType === ItemIds.Bamboo) {
      bambooTotal += goods.count;
    } else {
      requirements.push({ itemType: goods.itemType, count: goods.count });
    }
  }

  if (bambooTotal > 0) {
    requirements.unshift({ itemType: ItemIds.Bamboo, count: bambooTotal });
  }

  return requirements;
}

// Exact staging capacity for one site (architecture D2): one slot per
// potentially-full 64-stack — Σ ceil(count / 64) over the requirements.
export function StagingSlotCount(requirements: GoodsRequirement[]): number {
  let slots = 0;
  for (const requirement of requirements) {
    slots += Math.ceil(requirement.count / STACK_SIZE_LIMIT);
  }
  return slots;
}

// Slot-scan over any IInventory (architecture D1) — the InventoryService.Count
// loop, but for inventories that are not attached to an IBuilding (the
// job-owned staging is a plain domain object, not a building).
export function CountItem(inventory: IInventory, item: ItemIds): number {
  let total = 0;
  for (const slot of inventory.GetSlots()) {
    if (slot.itemType === item) {
      total += slot.count;
    }
  }
  return total;
}
