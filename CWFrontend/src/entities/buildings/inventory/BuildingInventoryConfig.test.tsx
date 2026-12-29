import { TextureService } from '_services/index';
import {
  BUILDING_SLOT_COUNTS,
  GetSlotCount,
} from '_buildings/index';
import { GetProductionRecipe } from '_buildings/inventory/ProductionRecipes';
import { ItemIds } from '_utilities/Enums';
import { GetBuildingGoodsRequirements } from './ConstructionGoodsConfig';

// CAV-022 test design suite B (CFG-01..CFG-05): per-building-type slot-count
// configuration — data-driven, exhaustive over the 19 construction types,
// fail-safe for unknown names (plants). CAV-027 (architecture D4): the
// Woodworks resolves through its production recipe (2 input + 2 output = 4
// slots, the single source of truth) — the plain-count table no longer
// carries a Woodworks key. CAV-028: the Stoneworks follows — recipe-driven 4
// slots (Stone rows 0–1, Brick rows 2–3); the plain table lost its row too.

// The catalogue: 6 houses, 3 storages, 10 factories — every concrete
// constructor's super() name (verified against the live tree). The Woodworks,
// Stoneworks, and Steelworks entries are the recipe-driven values (CAV-027/
// 028/031), not table rows.
const CATALOGUE: Record<string, number> = {
  MainHouse: 10,
  TinyHouse: 2,
  SmallHouse: 4,
  MediumHouse: 6,
  BigHouse: 8,
  HugeHouse: 10,
  SmallStorageHouse: 12,
  MediumStorageHouse: 24,
  BigStorageHouse: 48,
    Woodworks: 4,
  Stoneworks: 4,
  Steelworks: 3,
  Waterworks: 8,
  ToolFactory: 8,
  CogwheelFactory: 8,
  FoodFactory: 8,
  CharcoalBurner: 8,
  Laboratory: 8,
  CrystalLoadingstation: 8,
};

describe('BuildingInventoryConfig (CAV-022 CFG)', () => {
  beforeEach(() => {
    // Import-order guard: entering the buildings -> services cycle from the
    // services side first is the established convention (Plant.test).
    const fakeTexture = { dispose: jest.fn() } as any;
    (TextureService as any).Instance = {
      Destroy: jest.fn(),
      GetTexture: jest.fn(() => fakeTexture),
      GetBuildingTexture: jest.fn(() => fakeTexture),
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
  });

  it('CFG-01: every catalogue building name resolves to its configured slot count (AC-1, AC-2)', () => {
    // Arrange + Act + Assert — table-driven over all 19 construction types;
    // the Woodworks, Stoneworks, and Steelworks resolve through their
    // recipes (4, 4, and 3 slots).
    for (const name of Object.keys(CATALOGUE)) {
      expect(GetSlotCount(name)).toBe(CATALOGUE[name]);
    }
  });

  it('CFG-02: an unknown name resolves to 0 slots — fail-safe, never negative', () => {
    // Arrange
    const unknown = 'NotABuilding';

    // Act + Assert
    expect(GetSlotCount(unknown)).toBe(0);
    expect(GetSlotCount('')).toBe(0);
    expect(GetSlotCount(undefined as any)).toBe(0);
  });

  it('CFG-03: plant names (Bamboo, Tree) resolve to 0 slots — scope guard', () => {
    // Arrange + Act + Assert — plants are not inventory holders.
    expect(GetSlotCount('Bamboo')).toBe(0);
    expect(GetSlotCount('Tree')).toBe(0);
  });

  it('CFG-04: slot counts differ per building type — houses scale, storages are the largest', () => {
    // Arrange
    const values = Object.values(BUILDING_SLOT_COUNTS);

    // Act + Assert — configuration is per-type, not uniform: distinct values
    // exist, the storage family strictly grows, houses stay below storages.
    expect(new Set(values).size).toBeGreaterThan(1);
    expect(GetSlotCount('SmallStorageHouse')).toBeLessThan(GetSlotCount('MediumStorageHouse'));
    expect(GetSlotCount('MediumStorageHouse')).toBeLessThan(GetSlotCount('BigStorageHouse'));
    expect(GetSlotCount('TinyHouse')).toBeLessThan(GetSlotCount('HugeHouse'));
    expect(GetSlotCount('HugeHouse')).toBeLessThan(GetSlotCount('SmallStorageHouse'));
  });

  it('CFG-05: the plain-count record is exhaustive over the 17 non-production types (CAV-031)', () => {
    // Arrange + Act
    const keys = Object.keys(BUILDING_SLOT_COUNTS);

    // Assert — Record<> gives compile-time exhaustiveness; this pins the
        // runtime shape: 16 keys (Woodworks, Stoneworks, and Steelworks live in
    // their recipes as of CAV-031), all positive integers (slot counts are
    // data).
    expect(keys).toHaveLength(16);
    expect(keys.sort()).toEqual(Object.keys(CATALOGUE).filter(name => name !== 'Woodworks' && name !== 'Stoneworks' && name !== 'Steelworks').sort());
    for (const value of Object.values(BUILDING_SLOT_COUNTS)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });
});

// CAV-027 (architecture D4): the production building's slot layout resolves
// through the recipe — input slots first, then output slots, kind-gated.
describe('Woodworks recipe-driven slot layout (CAV-027 CFG-06)', () => {
  beforeEach(() => {
    const fakeTexture = { dispose: jest.fn() } as any;
    (TextureService as any).Instance = {
      Destroy: jest.fn(),
      GetTexture: jest.fn(() => fakeTexture),
      GetBuildingTexture: jest.fn(() => fakeTexture),
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
  });

  it('CFG-06a: GetSlotCount consults the recipe — 2 input + 2 output = 4 (the provisional 8 is gone)', () => {
    // Arrange + Act + Assert
    expect(GetProductionRecipe('Woodworks')).not.toBeNull();
    expect(GetSlotCount('Woodworks')).toBe(4);
  });

  it('CFG-06b: non-production names still resolve through the plain table', () => {
    // Arrange + Act + Assert — the recipe consult is name-scoped.
        expect(GetProductionRecipe('TinyHouse')).toBeNull();
    expect(GetProductionRecipe('SmallStorageHouse')).toBeNull();
    expect(GetSlotCount('Waterworks')).toBe(8);
  });
});

// CAV-031 (architecture D2): the Steelworks re-layout — the provisional 8
// becomes the recipe-driven 2 input (Iron, Coal — one slot per input entry)
// + 1 output (Steel) = 3, the Woodworks/Stoneworks precedent; the shadow row
// stays dead data (recipe-first resolution, Woodworks precedent).
describe('Steelworks recipe-driven slot layout (CAV-031 CFG-08)', () => {
  beforeEach(() => {
    const fakeTexture = { dispose: jest.fn() } as any;
    (TextureService as any).Instance = {
      Destroy: jest.fn(),
      GetTexture: jest.fn(() => fakeTexture),
      GetBuildingTexture: jest.fn(() => fakeTexture),
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
  });

  it('CFG-08a: GetSlotCount consults the dual-input recipe — 2 input entries + 1 output = 3', () => {
    // Arrange + Act + Assert
    expect(GetProductionRecipe('Steelworks')).not.toBeNull();
    expect(GetSlotCount('Steelworks')).toBe(3);
    expect(BUILDING_SLOT_COUNTS).not.toHaveProperty('Steelworks');
  });

  it('CFG-08b: construction staging is untouched — the Steelworks stays the biggest tier', () => {
    // Arrange + Act + Assert — TC-C1's data face: the recipe re-layout does
    // not disturb construction goods (staging flows unchanged until state 4).
    // The biggest tier is Bamboo 10 / Stone 10 / Planks 10 / Steel 10, and
    // the scaffolding Bamboo (width × height = 15 for the 3×5 Steelworks)
    // sums into the Bamboo line (25), unshifted first (the
    // ConstructionGoodsConfig shape).
    expect(GetBuildingGoodsRequirements('Steelworks', 5, 3)).toEqual([
      { itemType: ItemIds.Bamboo, count: 25 },
      { itemType: ItemIds.Stone, count: 10 },
      { itemType: ItemIds.Planks, count: 10 },
      { itemType: ItemIds.Steel, count: 10 },
    ]);
  });
});

// CAV-030 (architecture D1/D2): the mine slot layouts resolve through the two
// new recipe entries - 1 Log input slot + 2 ore output slots = 3 each - and
// the recipeless mine names keep the 0-slot fail-safe (inert mines stay
// stockless exactly as before, R5).
describe('Mine recipe-driven slot layout (CAV-030 CFG-07)', () => {
  beforeEach(() => {
    const fakeTexture = { dispose: jest.fn() } as any;
    (TextureService as any).Instance = {
      Destroy: jest.fn(),
      GetTexture: jest.fn(() => fakeTexture),
      GetBuildingTexture: jest.fn(() => fakeTexture),
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
  });

  it.each([
    ['Coalmine', 3],
    ['Ironmine', 3],
  ])('CFG-07a: GetSlotCount consults the recipe - %s resolves %s slots (1 input + 2 output)', (name, expected) => {
    // Arrange + Act + Assert - the recipe entries alone lay out the mines'
    // inventories; the plain-count table stays untouched (mine names were
    // never in BUILDING_SLOT_COUNTS).
    expect(GetProductionRecipe(name)).not.toBeNull();
    expect(GetSlotCount(name)).toBe(expected);
  });

  it('CFG-07b: the recipeless mine names keep the 0-slot fail-safe (inert mines)', () => {
    // Arrange + Act + Assert - Goldmine/Crystalmine/Mithrilmine resolve 0
    // slots exactly as before the story; unknown names unchanged.
    expect(GetProductionRecipe('Goldmine')).toBeNull();
    expect(GetSlotCount('Goldmine')).toBe(0);
    expect(GetProductionRecipe('Crystalmine')).toBeNull();
    expect(GetSlotCount('Crystalmine')).toBe(0);
    expect(GetProductionRecipe('Mithrilmine')).toBeNull();
    expect(GetSlotCount('Mithrilmine')).toBe(0);
    expect(GetSlotCount('NotAMine')).toBe(0);
  });
});

// CAV-028 (architecture D1): the Stoneworks re-layout — the provisional 8
// becomes the recipe-driven 2 input (Stone) + 2 output (Brick) = 4, the
// Woodworks precedent; the shadow row is gone (single source of truth).
describe('Stoneworks recipe-driven slot layout (CAV-028 CFG-07)', () => {
  beforeEach(() => {
    const fakeTexture = { dispose: jest.fn() } as any;
    (TextureService as any).Instance = {
      Destroy: jest.fn(),
      GetTexture: jest.fn(() => fakeTexture),
      GetBuildingTexture: jest.fn(() => fakeTexture),
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
  });

  it('CFG-07a: GetSlotCount consults the recipe — 2 input + 2 output = 4 (the provisional 8 is gone)', () => {
    // Arrange + Act + Assert
    expect(GetProductionRecipe('Stoneworks')).not.toBeNull();
    expect(GetSlotCount('Stoneworks')).toBe(4);
    expect(BUILDING_SLOT_COUNTS).not.toHaveProperty('Stoneworks');
  });

  it('CFG-07b: construction staging is untouched — the Stoneworks stays the bigger tier', () => {
    // Arrange + Act + Assert — TC-C1's data face: the recipe re-layout does
    // not disturb construction goods (staging flows unchanged until state 4).
    // The bigger tier is Bamboo 6 / Stone 6 / Planks 6, and the scaffolding
    // Bamboo (width × height = 15 for the 3×5 Stoneworks) sums into the
    // Bamboo line (21), unshifted first (the ConstructionGoodsConfig shape).
    expect(GetBuildingGoodsRequirements('Stoneworks', 5, 3)).toEqual([
      { itemType: ItemIds.Bamboo, count: 21 },
      { itemType: ItemIds.Stone, count: 6 },
      { itemType: ItemIds.Planks, count: 6 },
    ]);
  });
});
