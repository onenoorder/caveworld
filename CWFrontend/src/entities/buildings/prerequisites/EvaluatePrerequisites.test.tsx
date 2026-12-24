import { ItemIds } from '_utilities/Enums';
import { GoodsRequirement } from '_buildings/inventory/ConstructionGoodsConfig';
import { EvaluatePrerequisites } from './EvaluatePrerequisites';

// CAV-017 test design suite 1 (T-EV-01..T-EV-11): the pure evaluator — the
// met comparator every gate consumer shares, the exact-boundary semantics
// (have === count counts as met, R4), the rows-carry-ALL-requirements tooltip
// contract (T-EV-06), config-order preservation (T-EV-08), the vacuous empty
// fail-safe (T-EV-01), and purity (T-EV-10). No services, no doubles: the
// stock lookup is a plain closure.

const R = (itemType: ItemIds, count: number): GoodsRequirement => ({ itemType, count });

describe('EvaluatePrerequisites (CAV-017 EV)', () => {
  it('T-EV-01: empty requirements evaluate vacuously met with no rows (plants/mines/unknown fail-safe)', () => {
    // Act
    const evaluation = EvaluatePrerequisites([], () => 0);

    // Assert
    expect(evaluation).toEqual({ met: true, rows: [] });
  });

  it('T-EV-02: have === count is MET — the exact-boundary comparator (R4)', () => {
    // Act
    const evaluation = EvaluatePrerequisites([R(ItemIds.Bamboo, 8)], () => 8);

    // Assert
    expect(evaluation.met).toBe(true);
    expect(evaluation.rows).toEqual([{ itemType: ItemIds.Bamboo, count: 8, have: 8, met: true }]);
  });

  it('T-EV-03: have === count - 1 is UNMET — one below the boundary (R4)', () => {
    // Act
    const evaluation = EvaluatePrerequisites([R(ItemIds.Stone, 4)], () => 3);

    // Assert
    expect(evaluation.met).toBe(false);
    expect(evaluation.rows[0]).toEqual({ itemType: ItemIds.Stone, count: 4, have: 3, met: false });
  });

  it('T-EV-04: have > count is met with surplus (P1)', () => {
    // Act + Assert
    expect(EvaluatePrerequisites([R(ItemIds.Planks, 6)], () => 40).met).toBe(true);
  });

  it('T-EV-05: multiple requirements, all met → met with every row met', () => {
    // Act
    const evaluation = EvaluatePrerequisites(
      [R(ItemIds.Bamboo, 12), R(ItemIds.Stone, 6), R(ItemIds.Planks, 6)],
      item => (item === ItemIds.Bamboo ? 21 : item === ItemIds.Stone ? 22 : 6),
    );

    // Assert
    expect(evaluation.met).toBe(true);
    expect(evaluation.rows.every(row => row.met)).toBe(true);
  });

  it('T-EV-06: mixed stock → met=false; met rows stay true, unmet false — rows carry ALL requirements (P0)', () => {
    // Act — Bamboo short, Stone exactly at the boundary, Wood surplus.
    const evaluation = EvaluatePrerequisites(
      [R(ItemIds.Bamboo, 12), R(ItemIds.Stone, 6), R(ItemIds.Planks, 6)],
      item => (item === ItemIds.Bamboo ? 5 : item === ItemIds.Stone ? 6 : 40),
    );

    // Assert — the tooltip tints EVERY row; the unmet subset alone would not
    // render the moss-green rows.
    expect(evaluation.met).toBe(false);
    expect(evaluation.rows.map(row => row.met)).toEqual([false, true, true]);
    expect(evaluation.rows).toHaveLength(3);
  });

  it('T-EV-07: everything unmet → met=false, every row false', () => {
    // Act
    const evaluation = EvaluatePrerequisites(
      [R(ItemIds.Bamboo, 30), R(ItemIds.Stone, 10), R(ItemIds.Planks, 10), R(ItemIds.Steel, 10)],
      () => 0,
    );

    // Assert
    expect(evaluation.met).toBe(false);
    expect(evaluation.rows.every(row => !row.met)).toBe(true);
  });

  it('T-EV-08: row order preserves the input (config) order — never re-sorted', () => {
    // Arrange — an order deliberately not item-id ascending.
    const requirements = [R(ItemIds.Steel, 10), R(ItemIds.Planks, 10), R(ItemIds.Stone, 10), R(ItemIds.Bamboo, 25)];

    // Act
    const evaluation = EvaluatePrerequisites(requirements, () => 99);

    // Assert
    expect(evaluation.rows.map(row => row.itemType)).toEqual(
      [ItemIds.Steel, ItemIds.Planks, ItemIds.Stone, ItemIds.Bamboo]);
  });

  it('T-EV-09: the available closure is consulted exactly once per requirement (no redundant lookups)', () => {
    // Arrange
    const available = jest.fn(() => 7);

    // Act
    EvaluatePrerequisites([R(ItemIds.Bamboo, 8), R(ItemIds.Stone, 4)], available);

    // Assert — two requirements, two calls.
    expect(available).toHaveBeenCalledTimes(2);
  });

  it('T-EV-10: purity — evaluation does not mutate the requirements input', () => {
    // Arrange
    const requirements = [R(ItemIds.Bamboo, 8), R(ItemIds.Stone, 4)];
    const snapshot = JSON.stringify(requirements);

    // Act
    const evaluation = EvaluatePrerequisites(requirements, () => 0);

    // Assert
    expect(JSON.stringify(requirements)).toBe(snapshot);
    expect(evaluation.rows[0].count).toBe(8);
  });

  it('T-EV-11: have = 0 against count > 0 is unmet — the fresh-boot state', () => {
    // Act + Assert
    const evaluation = EvaluatePrerequisites([R(ItemIds.Bamboo, 8)], () => 0);
    expect(evaluation.met).toBe(false);
    expect(evaluation.rows[0]).toEqual({ itemType: ItemIds.Bamboo, count: 8, have: 0, met: false });
  });
});
