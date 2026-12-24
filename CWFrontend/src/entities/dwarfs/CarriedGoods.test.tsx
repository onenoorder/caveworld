import { ItemIds } from '_utilities/Enums';
import { CarriedGoods, DWARF_CARRY_LIMIT, GiveCarried, TakeCarried } from '_dwarfs/index';

// CAV-019 test design suite A (CGD-01..CGD-11): the pure carried-goods rules
// module (architecture D1/D3/D7) — capacity matrix, kind discipline, clamping,
// report-sum invariants, and the serializable phase-2 shape. Pure functions
// over plain objects; no doubles (test design §2).

function emptyGoods(): CarriedGoods {
  return { carriedItem: null, carriedCount: 0 };
}

describe('CarriedGoods pure rules (CAV-019 CGD)', () => {
  it('CGD-01: GiveCarried into empty goods, qty 3 — kind set on first acceptance, count 3', () => {
    // Arrange
    const goods = emptyGoods();

    // Act
    const result = GiveCarried(goods, ItemIds.Planks, 3);

    // Assert — the plain-data state contract (D1): a serializable pair.
    expect(result).toEqual({ accepted: 3, rejected: 0 });
    expect(goods.carriedItem).toBe(ItemIds.Planks);
    expect(goods.carriedCount).toBe(3);
  });

  it('CGD-02: kind-change rejection — a second kind while carrying moves nothing (AC-1, I3)', () => {
    // Arrange
    const goods: CarriedGoods = { carriedItem: ItemIds.Planks, carriedCount: 3 };

    // Act
    const result = GiveCarried(goods, ItemIds.Stone, 2);

    // Assert — rejected whole; state deep-unchanged.
    expect(result).toEqual({ accepted: 0, rejected: 2 });
    expect(goods.carriedItem).toBe(ItemIds.Planks);
    expect(goods.carriedCount).toBe(3);
  });

  it('CGD-03: boundary matrix on empty goods — qty 0 / 1 / 6 / 7 (AC-1/AC-5, R2)', () => {
    // Arrange — table-driven: the off-by-one boundaries of the 6-cap.
    const cases: Array<{ qty: number; accepted: number; rejected: number; count: number; item: ItemIds | null }> = [
      { qty: 0, accepted: 0, rejected: 0, count: 0, item: null },
      { qty: 1, accepted: 1, rejected: 0, count: 1, item: ItemIds.Planks },
      { qty: 6, accepted: 6, rejected: 0, count: 6, item: ItemIds.Planks }, // exact fill
      { qty: 7, accepted: 6, rejected: 1, count: 6, item: ItemIds.Planks }, // overflow remainder
    ];

    for (const c of cases) {
      // Act
      const goods = emptyGoods();
      const result = GiveCarried(goods, ItemIds.Planks, c.qty);

      // Assert
      expect(result).toEqual({ accepted: c.accepted, rejected: c.rejected });
      expect(goods.carriedCount).toBe(c.count);
      expect(goods.carriedItem).toBe(c.item);
      expect(result.accepted + result.rejected).toBe(c.qty);
    }
  });

  it('CGD-04: partial fill — top-up to the limit reports the remainder', () => {
    // Arrange
    const goods: CarriedGoods = { carriedItem: ItemIds.Planks, carriedCount: 3 };

    // Act
    const result = GiveCarried(goods, ItemIds.Planks, 5);

    // Assert
    expect(result).toEqual({ accepted: 3, rejected: 2 });
    expect(goods.carriedCount).toBe(6);
    expect(goods.carriedItem).toBe(ItemIds.Planks);
  });

  it('CGD-05: kind clears when the count reaches zero (AC-4, I1)', () => {
    // Arrange
    const goods: CarriedGoods = { carriedItem: ItemIds.Planks, carriedCount: 4 };

    // Act
    const result = TakeCarried(goods, ItemIds.Planks, 4);

    // Assert — I1: count 0 ⇔ kind null.
    expect(result).toEqual({ removed: 4, missing: 0 });
    expect(goods.carriedItem).toBeNull();
    expect(goods.carriedCount).toBe(0);
  });

  it('CGD-06: take-clamp — requesting more than carried reports the shortage (AC-1/AC-3 analogue)', () => {
    // Arrange
    const goods: CarriedGoods = { carriedItem: ItemIds.Planks, carriedCount: 3 };

    // Act
    const result = TakeCarried(goods, ItemIds.Planks, 7);

    // Assert — clamped to carried; count never negative; kind cleared.
    expect(result).toEqual({ removed: 3, missing: 4 });
    expect(goods.carriedCount).toBe(0);
    expect(goods.carriedItem).toBeNull();
  });

  it('CGD-07: take of a kind not carried — nothing moves (R3)', () => {
    // Arrange
    const goods: CarriedGoods = { carriedItem: ItemIds.Planks, carriedCount: 3 };

    // Act
    const result = TakeCarried(goods, ItemIds.Stone, 2);

    // Assert — missing 2; state deep-unchanged.
    expect(result).toEqual({ removed: 0, missing: 2 });
    expect(goods.carriedItem).toBe(ItemIds.Planks);
    expect(goods.carriedCount).toBe(3);
  });

  it('CGD-08: qty <= 0 no-ops — never throws, state unchanged', () => {
    // Arrange
    const goods = emptyGoods();
    const carrying: CarriedGoods = { carriedItem: ItemIds.Stone, carriedCount: 2 };

    // Act + Assert — zero and negative quantities are no-ops on every rule.
    expect(GiveCarried(goods, ItemIds.Planks, 0)).toEqual({ accepted: 0, rejected: 0 });
    expect(GiveCarried(goods, ItemIds.Planks, -3)).toEqual({ accepted: 0, rejected: 0 });
    expect(TakeCarried(goods, ItemIds.Planks, 0)).toEqual({ removed: 0, missing: 0 });
    expect(TakeCarried(goods, ItemIds.Planks, -2)).toEqual({ removed: 0, missing: -2 });
    expect(goods).toEqual({ carriedItem: null, carriedCount: 0 });

    expect(GiveCarried(carrying, ItemIds.Stone, 0)).toEqual({ accepted: 0, rejected: 0 });
    expect(TakeCarried(carrying, ItemIds.Stone, 0)).toEqual({ removed: 0, missing: 0 });
    expect(carrying).toEqual({ carriedItem: ItemIds.Stone, carriedCount: 2 });
  });

  it('CGD-09: report-sum + invariant sweep across states and quantities (R2/R3, D4)', () => {
    // Arrange — every goods shape the rules can meet × every qty boundary.
    const states: CarriedGoods[] = [
      { carriedItem: null, carriedCount: 0 },
      { carriedItem: ItemIds.Planks, carriedCount: 3 },
      { carriedItem: ItemIds.Planks, carriedCount: DWARF_CARRY_LIMIT },
    ];
    const quantities = [0, 1, 2, 3, 5, 6, 7, 10];
    const kinds = [ItemIds.Planks, ItemIds.Stone];

    for (const goods of states) {
      for (const kind of kinds) {
        for (const qty of quantities) {
          // Act
          const clone: CarriedGoods = { ...goods };
          const give = GiveCarried(clone, kind, qty);
          const cloneTwo: CarriedGoods = { ...goods };
          const take = TakeCarried(cloneTwo, kind, qty);

          // Assert — report sums: nothing is lost or created (NAM-01
          // vocabulary); invariants I1/I2 hold post-op.
          expect(give.accepted + give.rejected).toBe(qty);
          expect(take.removed + take.missing).toBe(qty);
          expect(clone.carriedCount).toBeGreaterThanOrEqual(0);
          expect(clone.carriedCount).toBeLessThanOrEqual(DWARF_CARRY_LIMIT);
          expect((clone.carriedCount === 0) === (clone.carriedItem === null)).toBe(true);
          expect(cloneTwo.carriedCount).toBeGreaterThanOrEqual(0);
          expect(cloneTwo.carriedCount).toBeLessThanOrEqual(DWARF_CARRY_LIMIT);
          expect((cloneTwo.carriedCount === 0) === (cloneTwo.carriedItem === null)).toBe(true);
        }
      }
    }
  });

  it('CGD-10: kind change is allowed only at count 0 (I3 positive path)', () => {
    // Arrange
    const goods: CarriedGoods = { carriedItem: ItemIds.Planks, carriedCount: 2 };

    // Act — exhaust Wood to 0, then switch to Stone.
    TakeCarried(goods, ItemIds.Planks, 2);
    expect(goods).toEqual({ carriedItem: null, carriedCount: 0 });
    const result = GiveCarried(goods, ItemIds.Stone, 2);

    // Assert — the kind flipped cleanly at the empty point.
    expect(result).toEqual({ accepted: 2, rejected: 0 });
    expect(goods.carriedItem).toBe(ItemIds.Stone);
    expect(goods.carriedCount).toBe(2);
  });

  it('CGD-11: serializable shape — JSON round-trip yields plain primitives (phase-2 pin, D1)', () => {
    // Arrange — one goods per kind state: empty and carrying.
    const empty = emptyGoods();
    const carrying: CarriedGoods = { carriedItem: ItemIds.Stone, carriedCount: 6 };

    // Act
    const roundEmpty = JSON.parse(JSON.stringify(empty));
    const roundCarrying = JSON.parse(JSON.stringify(carrying));

    // Assert — plain { number|null, number } — no functions, no object
    // references: the phase-2 persistence surface.
    expect(Object.keys(roundEmpty).sort()).toEqual(['carriedCount', 'carriedItem']);
    expect(Object.keys(roundCarrying).sort()).toEqual(['carriedCount', 'carriedItem']);
    expect(roundEmpty).toEqual({ carriedItem: null, carriedCount: 0 });
    expect(roundCarrying).toEqual({ carriedItem: ItemIds.Stone, carriedCount: 6 });
  });
});
