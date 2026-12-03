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
    it('SG-01: MainHouse is configured with 20 Wood + 20 Stone — provisional values pinned, counts within 1..64 (D2/D5, AC-2/AC-3)', () => {
      // Arrange + Act
      const entries = STARTING_GOODS.MainHouse;

      // Assert
      expect(entries).toHaveLength(2);
      expect(entries[0]).toEqual({ itemType: ItemIds.Wood, count: 20 });
      expect(entries[1]).toEqual({ itemType: ItemIds.Stone, count: 20 });
      for (const entry of entries) {
        expect(entry.count).toBeGreaterThanOrEqual(1);
        expect(entry.count).toBeLessThanOrEqual(64);
      }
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

      // Act + Assert — Wood → slot 0, Stone → slot 1 via Inventory's
      // index-order semantics.
      expect(entries[0].itemType).toBe(ItemIds.Wood);
      expect(entries[1].itemType).toBe(ItemIds.Stone);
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
        { itemType: ItemIds.Wood, count: 20 },
        { itemType: ItemIds.Stone, count: 20 },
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

      // Assert — 2 entries ≤ 10 slots, counts valid.
      expect(error).toBeNull();
    });

    it('SG-05: rule 1 — duplicate itemType is rejected with a message naming the rule (D4, AC-4)', () => {
      // Arrange
      const entries = [
        { itemType: ItemIds.Wood, count: 10 },
        { itemType: ItemIds.Wood, count: 10 },
      ];

      // Act
      const error = ValidateStartingGoods(entries, 10);

      // Assert
      expect(error).not.toBeNull();
      expect(error).toMatch(/duplicate/i);
    });

    it('SG-06: rule 2 lower bound — count < 1 is rejected; negative counts too (D4, AC-4)', () => {
      // Arrange
      const zeroCount = [{ itemType: ItemIds.Wood, count: 0 }];
      const negativeCount = [{ itemType: ItemIds.Wood, count: -5 }];

      // Act
      const zeroError = ValidateStartingGoods(zeroCount, 10);
      const negativeError = ValidateStartingGoods(negativeCount, 10);

      // Assert
      expect(zeroError).not.toBeNull();
      expect(zeroError).toMatch(/at least 1/i);
      expect(negativeError).not.toBeNull();
    });

    it('SG-07: rule 2 upper bound — count > 64 is rejected; 65 is the first invalid value (D4, AC-2/AC-4)', () => {
      // Arrange
      const entries = [{ itemType: ItemIds.Wood, count: 65 }];

      // Act
      const error = ValidateStartingGoods(entries, 10);

      // Assert
      expect(error).not.toBeNull();
      expect(error).toMatch(/stack size limit/i);
    });

    it('SG-08: rule 3 — more entries than slot capacity is rejected with a message naming capacity (D4, AC-4 — the cannot-fit guard)', () => {
      // Arrange — 3 distinct entries vs 2 slots.
      const entries = [
        { itemType: ItemIds.Wood, count: 10 },
        { itemType: ItemIds.Stone, count: 10 },
        { itemType: ItemIds.Steel, count: 10 },
      ];

      // Act
      const error = ValidateStartingGoods(entries, 2);

      // Assert
      expect(error).not.toBeNull();
      expect(error).toMatch(/capacity/i);
    });

    it('SG-09: boundary acceptance — count === 64 and entries.length === slotCount are valid (D4 exact-fit edges)', () => {
      // Arrange — one full stack; and two distinct entries filling 2 slots.
      const fullStack = [{ itemType: ItemIds.Wood, count: 64 }];
      const exactFit = [
        { itemType: ItemIds.Wood, count: 64 },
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
