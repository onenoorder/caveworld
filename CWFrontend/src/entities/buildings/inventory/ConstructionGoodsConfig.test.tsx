import { Vector3 } from 'three';
import { ItemIds } from '_utilities/Enums';
import { CountItem, GetBuildingGoodsRequirements, StagingSlotCount, STAIR_TILE_GOODS } from './ConstructionGoodsConfig';
import { Inventory } from './Inventory';

// CAV-023 test design suite CFG: the pure goods-requirements config — the
// approved formulas (scaffolding Bamboo = width × height merged with the tier
// list, stairs = STAIR_TILE_GOODS), the type→tier mapping, the fail-safe
// zero for unconfigured names, and the 64-stack staging capacity.

describe('ConstructionGoodsConfig (CAV-023 CFG)', () => {
  describe('GetBuildingGoodsRequirements', () => {
    it('CFG-01: unconfigured names resolve to zero requirements (fail-safe)', () => {
      // Arrange + Act — MainHouse and the mine names are deliberately absent.
      const mainHouse = GetBuildingGoodsRequirements('MainHouse', 4, 3);
      const mine = GetBuildingGoodsRequirements('CoalMine', 1, 1);
      const plant = GetBuildingGoodsRequirements('Bamboo', 1, 2);
      const nonsense = GetBuildingGoodsRequirements('NotABuilding', 2, 2);

      // Assert — no prep job, no gate: behavior identical to pre-story code.
      expect(mainHouse).toEqual([]);
      expect(mine).toEqual([]);
      expect(plant).toEqual([]);
      expect(nonsense).toEqual([]);
    });

    it('CFG-02: a small house needs scaffolding Bamboo (w×h) plus its tier goods', () => {
      // Arrange — TinyHouse (2×2, tier small: Bamboo 4 + Stone 4).
      // Act
      const requirements = GetBuildingGoodsRequirements('TinyHouse', 2, 2);

      // Assert — scaffolding Bamboo (4) merged with the tier Bamboo (4) into
      // one leading line item; Stone follows.
      expect(requirements).toEqual([
        { itemType: ItemIds.Bamboo, count: 8 },
        { itemType: ItemIds.Stone, count: 4 },
      ]);
    });

    it('CFG-03: a bigger building additionally needs Wood', () => {
      // Arrange — MediumHouse (3×2, tier bigger: Bamboo 6 + Stone 6 + Wood 6).
      // Act
      const requirements = GetBuildingGoodsRequirements('MediumHouse', 3, 2);

      // Assert
      expect(requirements).toEqual([
        { itemType: ItemIds.Bamboo, count: 12 },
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
        { itemType: ItemIds.Bamboo, count: 30 },
        { itemType: ItemIds.Stone, count: 10 },
        { itemType: ItemIds.Planks, count: 10 },
        { itemType: ItemIds.Steel, count: 10 },
      ]);
    });

    it('CFG-05: the tier mapping covers every placeable storage and factory name', () => {
      // Arrange + Act + Assert — the storage/factory families land on the
      // tiers their names imply (data-driven mapping, AC-4).
      expect(GetBuildingGoodsRequirements('SmallStorageHouse', 2, 2)).toEqual([
        { itemType: ItemIds.Bamboo, count: 8 },
        { itemType: ItemIds.Stone, count: 4 },
      ]);
      expect(GetBuildingGoodsRequirements('BigStorageHouse', 2, 2)).toEqual([
        { itemType: ItemIds.Bamboo, count: 14 },
        { itemType: ItemIds.Stone, count: 10 },
        { itemType: ItemIds.Planks, count: 10 },
        { itemType: ItemIds.Steel, count: 10 },
      ]);
      expect(GetBuildingGoodsRequirements('Woodworks', 2, 2)).toEqual([
        { itemType: ItemIds.Bamboo, count: 10 },
        { itemType: ItemIds.Stone, count: 6 },
        { itemType: ItemIds.Planks, count: 6 },
      ]);
      expect(GetBuildingGoodsRequirements('Steelworks', 2, 2)).toEqual([
        { itemType: ItemIds.Bamboo, count: 14 },
        { itemType: ItemIds.Stone, count: 10 },
        { itemType: ItemIds.Planks, count: 10 },
        { itemType: ItemIds.Steel, count: 10 },
      ]);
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
