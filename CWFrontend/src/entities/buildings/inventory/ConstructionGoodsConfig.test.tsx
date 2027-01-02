import { Vector3 } from 'three';
import { ItemIds } from '_utilities/Enums';
import { CountItem, GetBuildingGoodsRequirements, StagingSlotCount, STAIR_TILE_GOODS, MINE_GOODS, STEEL_MINE_GOODS } from './ConstructionGoodsConfig';
import { Inventory } from './Inventory';

// CAV-023 test design suite CFG: the pure goods-requirements config — the
// approved formulas (scaffolding Bamboo = 4 per cell, CAV-041, merged with
// the tier list, stairs = STAIR_TILE_GOODS), the type→tier mapping, the
// fail-safe zero for unconfigured names, and the 64-stack staging capacity.

describe('ConstructionGoodsConfig (CAV-023 CFG)', () => {
  describe('GetBuildingGoodsRequirements', () => {
    it('CFG-01: every mine resolves one line item; other unconfigured names stay fail-safe', () => {
      // Arrange + Act — MainHouse and the plants are deliberately absent;
      // the 5 mines resolve through the mine short-circuit (CAV-029); the
      // steel mines resolve six Steel since CAV-039.
      const mainHouse = GetBuildingGoodsRequirements('MainHouse', 4, 3);
      const plant = GetBuildingGoodsRequirements('Bamboo', 1, 2);
      const nonsense = GetBuildingGoodsRequirements('NotABuilding', 2, 2);

      // Assert — no prep job, no gate for the unconfigured names (pre-story
      // fail-safe); the log-mine trio keeps six Logs (CAV-029), the steel
            // mines resolve six Steel (CAV-039). The keys are the instance names — the BuildingIds casing stays [] (the
      // casing trap pinned so a copy-paste key can never silently gate).
      expect(mainHouse).toEqual([]);
      expect(plant).toEqual([]);
            expect(nonsense).toEqual([]);
      expect(GetBuildingGoodsRequirements('Coalmine', 1, 1)).toEqual([{ itemType: ItemIds.Log, count: 6 }]);
      expect(GetBuildingGoodsRequirements('Crystalmine', 1, 1)).toEqual([{ itemType: ItemIds.Steel, count: 6 }]);
      expect(GetBuildingGoodsRequirements('Goldmine', 1, 1)).toEqual([{ itemType: ItemIds.Log, count: 6 }]);
      expect(GetBuildingGoodsRequirements('Ironmine', 1, 1)).toEqual([{ itemType: ItemIds.Log, count: 6 }]);
      expect(GetBuildingGoodsRequirements('Mithrilmine', 1, 1)).toEqual([{ itemType: ItemIds.Steel, count: 6 }]);
      expect(GetBuildingGoodsRequirements('CoalMine', 1, 1)).toEqual([]);
      expect(GetBuildingGoodsRequirements('CrystalMine', 1, 1)).toEqual([]);
    });

    it('CFG-02: a small house needs scaffolding Bamboo (4/cell) plus its tier goods', () => {
      // Arrange — TinyHouse (2×2, tier small: Bamboo 4 + Stone 4).
      // Act
      const requirements = GetBuildingGoodsRequirements('TinyHouse', 2, 2);

      // Assert — scaffolding Bamboo (16) merged with the tier Bamboo (4) into
      // one leading line item; Stone follows.
            expect(requirements).toEqual([
        { itemType: ItemIds.Bamboo, count: 20 },
        { itemType: ItemIds.Stone, count: 4 },
      ]);
    });

    it('CFG-03: a bigger building additionally needs Wood', () => {
      // Arrange — MediumHouse (3×2, tier bigger: Bamboo 6 + Stone 6 + Wood 6).
      // Act
      const requirements = GetBuildingGoodsRequirements('MediumHouse', 3, 2);

      // Assert
            expect(requirements).toEqual([
        { itemType: ItemIds.Bamboo, count: 30 },
        { itemType: ItemIds.Stone, count: 6 },
        { itemType: ItemIds.Planks, count: 6 },
      ]);
    });

    it('CFG-04: a biggest building additionally needs Steel', () => {
      // Arrange — HugeHouse (4×5 = 20, tier biggest: +10 each).
      // Act
      const requirements = GetBuildingGoodsRequirements('HugeHouse', 4, 5);

      // Assert
            expect(requirements).toEqual([
        { itemType: ItemIds.Bamboo, count: 90 },
        { itemType: ItemIds.Stone, count: 10 },
        { itemType: ItemIds.Planks, count: 10 },
        { itemType: ItemIds.Steel, count: 10 },
      ]);
    });

    it('CFG-05: the tier mapping covers every placeable storage and factory name', () => {
      // Arrange + Act + Assert — the storage/factory families land on the
      // tiers their names imply (data-driven mapping, AC-4).
            expect(GetBuildingGoodsRequirements('SmallStorageHouse', 2, 2)).toEqual([
        { itemType: ItemIds.Bamboo, count: 20 },
        { itemType: ItemIds.Stone, count: 4 },
      ]);
            // CAV-041 rate repair (during CAV-042 validation): 2×2 biggest = 16
      // scaffold Bamboo (4/cell) + 10 tier = 26 — the former 30 was a stale
      // 5-per-cell leftover; every sibling expectation in this file already
      // uses the CAV-041 rate.
      expect(GetBuildingGoodsRequirements('BigStorageHouse', 2, 2)).toEqual([
        { itemType: ItemIds.Bamboo, count: 26 },
        { itemType: ItemIds.Stone, count: 10 },
        { itemType: ItemIds.Planks, count: 10 },
        { itemType: ItemIds.Steel, count: 10 },
      ]);
      // CAV-040: Woodworks/Stoneworks/Steelworks no longer resolve through the
      // tier table; their pins moved to CFG-11 (EXACT_GOODS_REQUIREMENTS).
    });

    it('CFG-11: exact overrides - Woodworks, Stoneworks, Steelworks each cost exactly 16 Planks + 12 Bricks (CAV-040)', () => {
      // Arrange + Act + Assert - the flat fixed list, identical for all three
      // names and independent of the footprint (no scaffolding Bamboo merge,
      // no tier lookup).
      expect(GetBuildingGoodsRequirements('Woodworks', 2, 2)).toEqual([
        { itemType: ItemIds.Planks, count: 16 },
        { itemType: ItemIds.Brick, count: 12 },
      ]);
      expect(GetBuildingGoodsRequirements('Stoneworks', 2, 2)).toEqual([
        { itemType: ItemIds.Planks, count: 16 },
        { itemType: ItemIds.Brick, count: 12 },
      ]);
      expect(GetBuildingGoodsRequirements('Stoneworks', 5, 3)).toEqual([
        { itemType: ItemIds.Planks, count: 16 },
        { itemType: ItemIds.Brick, count: 12 },
      ]);
      expect(GetBuildingGoodsRequirements('Steelworks', 2, 2)).toEqual([
        { itemType: ItemIds.Planks, count: 16 },
        { itemType: ItemIds.Brick, count: 12 },
      ]);
    });
  });

  // CAV-039 test design suite MCG (TC-08): per-mine construction goods — the
  // two steel mines resolve six Steel, the log trio keeps exactly six Logs,
  // and the requirement data stays single-sourced.
  describe('Per-mine construction goods (CAV-039 MCG, AC-4)', () => {
    it.each([
      ['Crystalmine', ItemIds.Steel],
      ['Mithrilmine', ItemIds.Steel],
    ])('MCG-01: %s stages exactly 6 Steel - one line item, no scaffolding (TC-08)', (name) => {
      // Arrange + Act + Assert - the resolved requirement for the site.
      expect(GetBuildingGoodsRequirements(name, 1, 1)).toEqual([{ itemType: ItemIds.Steel, count: 6 }]);
    });

    it('MCG-02: the log trio keeps exactly six Logs (sibling no-regression, TC-08)', () => {
      // Arrange + Act + Assert - Coalmine/Ironmine/Goldmine unchanged.
      for (const name of ['Coalmine', 'Ironmine', 'Goldmine']) {
        expect(GetBuildingGoodsRequirements(name, 1, 1)).toEqual([{ itemType: ItemIds.Log, count: 6 }]);
      }
    });

    it('MCG-03: the steel mines stage one 64-stack slot, same as the trio', () => {
      // Arrange + Act + Assert - 6 Steel = 1 slot (staging capacity mirrors
      // the log mines; no scaffolding slots on top).
      const steelSlots = StagingSlotCount(GetBuildingGoodsRequirements('Crystalmine', 1, 1));
      const logSlots = StagingSlotCount(GetBuildingGoodsRequirements('Coalmine', 1, 1));
      expect(steelSlots).toBe(1);
      expect(logSlots).toBe(1);
    });

    it('MCG-04: the requirement data is single-sourced and pinned', () => {
      // Arrange + Act + Assert - the exported data rows, pinned.
      expect(MINE_GOODS).toEqual({ itemType: ItemIds.Log, count: 6 });
      expect(STEEL_MINE_GOODS).toEqual({ itemType: ItemIds.Steel, count: 6 });
    });
  });

  describe('StagingSlotCount', () => {
    it('CFG-06: zero requirements take zero slots', () => {
      // Arrange + Act + Assert
      expect(StagingSlotCount([])).toBe(0);
    });

    it('CFG-07: one slot per potentially-full 64-stack — Σ ceil(count / 64)', () => {
      // Arrange
      const requirements = [
        { itemType: ItemIds.Bamboo, count: 8 },
        { itemType: ItemIds.Stone, count: 4 },
      ];

      // Act + Assert
      expect(StagingSlotCount(requirements)).toBe(2);
      expect(StagingSlotCount([{ itemType: ItemIds.Bamboo, count: 64 }])).toBe(1);
      expect(StagingSlotCount([{ itemType: ItemIds.Bamboo, count: 65 }])).toBe(2);
    });
  });

  describe('CountItem', () => {
    it('CFG-08: sums the matching slots of any IInventory', () => {
      // Arrange — a plain Inventory domain object (staging is not a building).
      const inventory = new Inventory(3);
      inventory.Add(ItemIds.Bamboo, 70); // fills slot 0 (64) + slot 1 (6)
      inventory.Add(ItemIds.Stone, 4);   // slot 2

      // Act
      const bamboo = CountItem(inventory, ItemIds.Bamboo);
      const stone = CountItem(inventory, ItemIds.Stone);
      const wood = CountItem(inventory, ItemIds.Planks);

      // Assert
      expect(bamboo).toBe(70);
      expect(stone).toBe(4);
      expect(wood).toBe(0);
    });

    it('CFG-09: an empty inventory counts zero', () => {
      // Arrange
      const inventory = new Inventory(2);

      // Act + Assert
      expect(CountItem(inventory, ItemIds.Bamboo)).toBe(0);
    });
  });

  describe('STAIR_TILE_GOODS (approved stair formula)', () => {
    it('CFG-10: one Bamboo per stair tile', () => {
      // Arrange — imported as data (the single source of the material id).

      // Act + Assert
      expect(STAIR_TILE_GOODS).toEqual({ itemType: ItemIds.Bamboo, count: 1 });
    });
  });
});
