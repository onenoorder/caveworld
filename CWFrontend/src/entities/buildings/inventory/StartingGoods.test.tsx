import { Vector3 } from 'three';
import {
  STARTING_GOODS,
  GetStartingGoods,
  ValidateStartingGoods,
} from './StartingGoods';
import { ItemIds } from '_utilities/Enums';
import { MainHouse } from '_houses/index';

// CAV-024 test design suite A (SG-01..SG-12): the pure starting-goods config
// module — table shape, fail-safe lookup, validation rules (architecture
// D2/D4/D5), plain-data shape, and the born-empty pin (D1).

describe('StartingGoods (CAV-024 SG)', () => {
  describe('table shape', () => {
        it('SG-01: MainHouse starts with 128 Bamboo, 32 Stone, 64 Logs, 40 Planks, and 32 Bricks (CAV-027 + CAV-040)', () => {
      // Arrange + Act
      const entries = STARTING_GOODS.MainHouse;

      // Assert
      expect(entries).toEqual([
        { itemType: ItemIds.Bamboo, count: 128 },
        { itemType: ItemIds.Stone, count: 32 },
        { itemType: ItemIds.Log, count: 64 },
        { itemType: ItemIds.Planks, count: 40 },
        { itemType: ItemIds.Brick, count: 32 },
      ]);
    });

    it('SG-02: GetStartingGoods returns the table entries for the configured type (D2, AC-1 precondition/AC-3 — data flows from the table, no logic)', () => {
      // Arrange
      const table = STARTING_GOODS.MainHouse;

      // Act
      const entries = GetStartingGoods('MainHouse');

      // Assert
      expect(entries).toEqual(table);
    });

    it('SG-03: GetStartingGoods is fail-safe — unconfigured catalogue names, plant names and unknowns all resolve to [] (D2, AC-6)', () => {
      // Arrange
      const unconfigured = ['TinyHouse', 'Woodworks', 'Bamboo', 'Tree', 'NotABuilding', ''];

      // Act + Assert — unconfigured types can never pre-load.
      for (const name of unconfigured) {
        expect(GetStartingGoods(name)).toEqual([]);
      }
    });

    it('SG-10: GetStartingGoods preserves declared table order — slot allocation is deterministic (D2)', () => {
      // Arrange
      const entries = GetStartingGoods('MainHouse');

      // Act + Assert — declared item order is preserved for deterministic
      // allocation.
            expect(entries[0].itemType).toBe(ItemIds.Bamboo);
      expect(entries[1].itemType).toBe(ItemIds.Stone);
      expect(entries[2].itemType).toBe(ItemIds.Log);
      expect(entries[3].itemType).toBe(ItemIds.Planks);
      expect(entries[4].itemType).toBe(ItemIds.Brick);
      expect(entries.map(entry => entry.itemType)).toEqual(
        STARTING_GOODS.MainHouse.map(entry => entry.itemType)
      );
    });

    it('SG-11: entries are plain data — each JSON-round-trips to {itemType, count}, no live references (D2, phase-2-ready)', () => {
      // Arrange
      const entries = STARTING_GOODS.MainHouse;

      // Act
      const roundTripped = JSON.parse(JSON.stringify(entries));

      // Assert — mirrors CAV-022 INV-16: ids and counts only.
            expect(roundTripped).toEqual([
        { itemType: ItemIds.Bamboo, count: 128 },
        { itemType: ItemIds.Stone, count: 32 },
        { itemType: ItemIds.Log, count: 64 },
        { itemType: ItemIds.Planks, count: 40 },
        { itemType: ItemIds.Brick, count: 32 },
      ]);
      expect(roundTripped[0].itemType).toEqual(entries[0].itemType);
    });
  });

  describe('validation', () => {
    it('SG-04: ValidateStartingGoods accepts the real table against the MainHouse slot count (D4)', () => {
      // Arrange
      const entries = STARTING_GOODS.MainHouse;

      // Act
      const error = ValidateStartingGoods(entries, 10);

      // Assert — the table's six entries need six stacks (CAV-040): fits within 10 slots.
            expect(error).toBeNull();
      expect(ValidateStartingGoods(entries, 6)).toBeNull();
      expect(ValidateStartingGoods(entries, 5)).toMatch(/capacity/i);
    });

    it('SG-05: rule 1 — duplicate itemType is rejected with a message naming the rule (D4, AC-4)', () => {
      // Arrange
      const entries = [
        { itemType: ItemIds.Planks, count: 10 },
        { itemType: ItemIds.Planks, count: 10 },
      ];

      // Act
      const error = ValidateStartingGoods(entries, 10);

      // Assert
      expect(error).not.toBeNull();
      expect(error).toMatch(/duplicate/i);
    });

    it('SG-06: rule 2 lower bound — count < 1 is rejected; negative counts too (D4, AC-4)', () => {
      // Arrange
      const zeroCount = [{ itemType: ItemIds.Planks, count: 0 }];
      const negativeCount = [{ itemType: ItemIds.Planks, count: -5 }];

      // Act
      const zeroError = ValidateStartingGoods(zeroCount, 10);
      const negativeError = ValidateStartingGoods(negativeCount, 10);

      // Assert
      expect(zeroError).not.toBeNull();
      expect(zeroError).toMatch(/at least 1/i);
      expect(negativeError).not.toBeNull();
    });

    it('SG-07: quantities over 64 are accepted when there are enough slots for multiple stacks (D4)', () => {
      // Arrange
      const entries = [{ itemType: ItemIds.Planks, count: 65 }];

      // Act + Assert
      expect(ValidateStartingGoods(entries, 2)).toBeNull();
      expect(ValidateStartingGoods(entries, 1)).toMatch(/capacity/i);
    });

    it('SG-08: required stacks exceeding slot capacity are rejected (D4, AC-4)', () => {
      // Arrange — two single-stack entries and one two-stack entry vs
      // two available slots.
      const entries = [
        { itemType: ItemIds.Planks, count: 10 },
        { itemType: ItemIds.Stone, count: 10 },
        { itemType: ItemIds.Steel, count: 65 },
      ];

      // Act
      const error = ValidateStartingGoods(entries, 2);

      // Assert
      expect(error).not.toBeNull();
      expect(error).toMatch(/capacity/i);
    });

    it('SG-09: boundary acceptance — a full stack and exact-fit stack capacity are valid (D4)', () => {
      // Arrange — one full stack; and two distinct entries filling 2 slots.
      const fullStack = [{ itemType: ItemIds.Planks, count: 64 }];
      const exactFit = [
        { itemType: ItemIds.Planks, count: 64 },
        { itemType: ItemIds.Stone, count: 64 },
      ];

      // Act + Assert — the exact-fit edges pass validation.
      expect(ValidateStartingGoods(fullStack, 1)).toBeNull();
      expect(ValidateStartingGoods(exactFit, 2)).toBeNull();
    });
  });

  describe('born-empty pin', () => {
    it('SG-12: a freshly constructed MainHouse holds 10 empty slots — entities never self-stock at construction (D1, AC-6, R1)', () => {
      // Arrange — no apply call: the rejected constructor pre-load must stay
      // rejected.
      const mainHouse = new MainHouse(new Vector3(0, 0, 0));

      // Act
      const slots = mainHouse.inventory.GetSlots();

      // Assert — all 10 slots { itemType: null, count: 0 }.
      expect(slots).toHaveLength(10);
      expect(slots.every(slot => slot.itemType === null && slot.count === 0)).toBe(true);
    });
  });
});
