import { Inventory } from './Inventory';
import { STACK_SIZE_LIMIT } from './IInventory';
import { ItemIds } from '_utilities/Enums';

// CAV-022 test design suite A (INV-01..INV-16): domain slot rules — 64-cap,
// one-type-per-slot, partials-first allocation, decrement-only removal,
// snapshot reads, serializable shape. Pure module — no doubles needed.

describe('Inventory slot model (CAV-022 INV)', () => {
  it('INV-01: a new inventory has slotCount empty slots — null type, count 0', () => {
    // Arrange
    const inventory = new Inventory(3);

    // Act
    const slots = inventory.GetSlots();

    // Assert
    expect(inventory.slotCount).toBe(3);
    expect(slots).toHaveLength(3);
    for (const slot of slots) {
      expect(slot.itemType).toBeNull();
      expect(slot.count).toBe(0);
    }
  });

  it('INV-02: STACK_SIZE_LIMIT is fixed at 64 (CAV-020 framing)', () => {
    // Arrange + Act + Assert
    expect(STACK_SIZE_LIMIT).toBe(64);
  });

  it('INV-03: items stack up to 64 in one slot — the 65th does not fit and is reported', () => {
    // Arrange
    const inventory = new Inventory(1);

    // Act
    const result = inventory.Add(ItemIds.Planks, 65);

    // Assert
    expect(result).toEqual({ accepted: 64, rejected: 1 });
    const slots = inventory.GetSlots();
    expect(slots[0].itemType).toBe(ItemIds.Planks);
    expect(slots[0].count).toBe(64);
  });

  it('INV-04: a different item type never enters a partial slot — it goes to an empty slot (AC-3)', () => {
    // Arrange
    const inventory = new Inventory(2);

    // Act
    inventory.Add(ItemIds.Planks, 10);
    const result = inventory.Add(ItemIds.Stone, 5);

    // Assert
    expect(result).toEqual({ accepted: 5, rejected: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0].itemType).toBe(ItemIds.Planks);
    expect(slots[0].count).toBe(10);
    expect(slots[1].itemType).toBe(ItemIds.Stone);
    expect(slots[1].count).toBe(5);
  });

  it('INV-05: a different item type with no empty slot is rejected with a reported remainder', () => {
    // Arrange — one slot, fully held by Wood.
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Planks, 64);

    // Act
    const result = inventory.Add(ItemIds.Stone, 5);

    // Assert
    expect(result).toEqual({ accepted: 0, rejected: 5 });
    expect(inventory.GetSlots()[0].itemType).toBe(ItemIds.Planks);
    expect(inventory.GetSlots()[0].count).toBe(64);
  });

  it('INV-06: allocation order is deterministic — partial matching slots first, then empty slots, in index order', () => {
    // Arrange — reachable state via the API: slot0 Wood 5 (partial), slot1
    // Stone 9, slot2 empty. A same-type add always fills the existing partial
    // before touching an empty slot (D6).
    const inventory = new Inventory(3);
    inventory.Add(ItemIds.Planks, 5);      // slot 0: Wood 5
    inventory.Add(ItemIds.Stone, 9);     // slot 1: Stone 9
                                       // slot 2: empty

    // Act — 30 Wood fits entirely in the partial (room 59).
    const result = inventory.Add(ItemIds.Planks, 30);

    // Assert
    expect(result).toEqual({ accepted: 30, rejected: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0].itemType).toBe(ItemIds.Planks);
    expect(slots[0].count).toBe(35);  // 5 + 30 — partial filled first
    expect(slots[1].count).toBe(9);   // different type untouched
    expect(slots[2].itemType).toBeNull(); // empty slot not used while partial had room
  });

  it('INV-06b: after partials are full, allocation continues into empty slots in index order', () => {
    // Arrange — slot 0: Wood 60 (room for 4).
    const inventory = new Inventory(3);
    inventory.Add(ItemIds.Planks, 60);

    // Act — 70 Wood: 4 fill slot 0, 64 fill slot 1, 2 go to slot 2.
    const result = inventory.Add(ItemIds.Planks, 70);

    // Assert
    expect(result).toEqual({ accepted: 70, rejected: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0].count).toBe(64);
    expect(slots[1].itemType).toBe(ItemIds.Planks);
    expect(slots[1].count).toBe(64);
    expect(slots[2].count).toBe(2);
  });

  it('INV-07: accepted + rejected === qty — nothing is silently dropped on every add', () => {
    // Arrange
    const cases: { slots: number, items: ItemIds, qty: number }[] = [
      { slots: 1, items: ItemIds.Planks, qty: 65 },
      { slots: 1, items: ItemIds.Stone, qty: 200 },
      { slots: 2, items: ItemIds.Food, qty: 129 },
      { slots: 0, items: ItemIds.Tool, qty: 10 },
      { slots: 3, items: ItemIds.Crystal, qty: 0 },
    ];
    for (const { slots: slotCount, items, qty } of cases) {
      const inventory = new Inventory(slotCount);

      // Act
      const result = inventory.Add(items, qty);

      // Assert — the loss-free invariant (R3).
      expect(result.accepted + result.rejected).toBe(qty);
    }
  });

  it('INV-08: qty <= 0 is a no-op returning zeros', () => {
    // Arrange
    const inventory = new Inventory(2);

    // Act
    expect(inventory.Add(ItemIds.Planks, 0)).toEqual({ accepted: 0, rejected: 0 });
    expect(inventory.Add(ItemIds.Planks, -3)).toEqual({ accepted: 0, rejected: 0 });
    expect(inventory.Remove(ItemIds.Planks, 0)).toEqual({ removed: 0, missing: 0 });
    expect(inventory.Remove(ItemIds.Planks, -2)).toEqual({ removed: 0, missing: 0 });

    // Assert — state untouched.
    expect(inventory.GetSlots()).toEqual([
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
    ]);
  });

  it('INV-09: removal decrements counts — removing 5 from a 64-stack leaves 59', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Planks, 64);

    // Act
    const result = inventory.Remove(ItemIds.Planks, 5);

    // Assert — the stack is decremented, never implicitly removed.
    expect(result).toEqual({ removed: 5, missing: 0 });
    expect(inventory.GetSlots()[0].itemType).toBe(ItemIds.Planks);
    expect(inventory.GetSlots()[0].count).toBe(59);
  });

  it('INV-10: removing more than available reports the shortage; counts never go negative', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Planks, 10);

    // Act
    const result = inventory.Remove(ItemIds.Planks, 15);

    // Assert
    expect(result).toEqual({ removed: 10, missing: 5 });
    expect(inventory.GetSlots()[0].count).toBe(0);
    expect(inventory.GetSlots()[0].itemType).toBeNull();
  });

  it('INV-11: remove decrements across matching slots in index order; a slot empties only at count 0', () => {
    // Arrange — same-type stacks across two slots: slot0 full (64), slot1 30.
    // (A same-type add fills the existing partial first, so a spread requires
    // filling one slot to 64 first.)
    const inventory = new Inventory(2);
    inventory.Add(ItemIds.Planks, 64); // slot 0: Wood 64 (full)
    inventory.Add(ItemIds.Planks, 30); // slot 1: Wood 30 (partial)

    // Act — remove 80: slot 0 gives 64 and empties, slot 1 gives 16.
    const result = inventory.Remove(ItemIds.Planks, 80);

    // Assert
    expect(result).toEqual({ removed: 80, missing: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0].itemType).toBeNull();
    expect(slots[0].count).toBe(0);
    expect(slots[1].itemType).toBe(ItemIds.Planks);
    expect(slots[1].count).toBe(14);
  });

  it('INV-12: removal of a missing item type reports everything as missing, slots untouched', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Planks, 5);

    // Act
    const result = inventory.Remove(ItemIds.Stone, 3);

    // Assert
    expect(result).toEqual({ removed: 0, missing: 3 });
    expect(inventory.GetSlots()[0].count).toBe(5);
  });

  it('INV-13: CanAccept sums free capacity across partial and empty slots for the item', () => {
    // Arrange — reachable state: Add(Wood,60) then Add(Wood,4) merges into
    // slot 0 (partials first) → slot0 Wood 64, slot1 Stone 7, slot2 empty.
    const inventory = new Inventory(3);
    inventory.Add(ItemIds.Planks, 60);   // slot 0: Wood partial
    inventory.Add(ItemIds.Stone, 7);   // slot 1: Stone partial
    inventory.Add(ItemIds.Planks, 4);    // slot 0: Wood 64 (fills the partial)

    // Act + Assert — Wood: slot 0 full (0) + empty slot 2 (64) = 64.
    expect(inventory.CanAccept(ItemIds.Planks, 999)).toBe(64);
    // Stone: 57 (slot 1) + 64 (slot 2) = 121.
    expect(inventory.CanAccept(ItemIds.Stone, 999)).toBe(121);
    // Tool: no matching partial, but the empty slot accepts → 64.
    expect(inventory.CanAccept(ItemIds.Tool, 999)).toBe(64);
  });

  it('INV-14: a 0-slot inventory accepts and holds nothing (plant fail-safe)', () => {
    // Arrange
    const inventory = new Inventory(0);

    // Act
    const add = inventory.Add(ItemIds.Planks, 10);
    const remove = inventory.Remove(ItemIds.Planks, 10);

    // Assert
    expect(add).toEqual({ accepted: 0, rejected: 10 });
    expect(remove).toEqual({ removed: 0, missing: 10 });
    expect(inventory.GetSlots()).toEqual([]);
    expect(inventory.slotCount).toBe(0);
  });

  it('INV-15: GetSlots returns a snapshot — mutating it cannot affect internal state', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Planks, 5);

    // Act
    const snapshot = inventory.GetSlots();
    snapshot[0].count = 999;
    snapshot[0].itemType = ItemIds.Crystal;
    snapshot.push({ itemType: null, count: 0 });

    // Assert
    expect(inventory.GetSlots()[0].count).toBe(5);
    expect(inventory.GetSlots()[0].itemType).toBe(ItemIds.Planks);
    expect(inventory.GetSlots()).toHaveLength(1);
  });

  it('INV-16: slot data is plain serializable data — JSON round-trip preserves it (R9)', () => {
    // Arrange
    const inventory = new Inventory(2);
    inventory.Add(ItemIds.Planks, 5);
    inventory.Add(ItemIds.Stone, 30);

    // Act
    const round = JSON.parse(JSON.stringify(inventory.GetSlots()));

    // Assert — plain ids/counts, no Three.js references (phase-2 persistence).
        expect(round).toEqual([
      { itemType: ItemIds.Planks, count: 5 },
      { itemType: ItemIds.Stone, count: 30 },
    ]);
    expect(() => JSON.stringify(inventory.GetSlots())).not.toThrow();
  });
});

// CAV-020 test design suite A (STK-01..STK-12): the formalized stacking
// contracts on the delivered slot model — boundary sweep 0/1/63/64/65,
// overflow split policy (Q1 resolved), allocation-order pins, clamped
// over-removal (S3/S4). Pure module — no doubles needed. Every arrangement is
// built through the public API (the partials-first/ascending rules make some
// literal slot layouts unreachable; each case documents its construction).
describe('Inventory stacking contracts (CAV-020 STK)', () => {
  it('STK-01: boundary sweep 0/1/63/64/65 on a 1-slot inventory (AC-1, AC-2, AC-6)', () => {
    // Arrange + Act + Assert — table-driven; the loss-free invariant holds at
    // every boundary and the 64th item fills the slot exactly.
    const cases = [0, 1, 63, 64, 65];
    for (const n of cases) {
      const inventory = new Inventory(1);
      const result = inventory.Add(ItemIds.Stone, n);

      expect(result).toEqual({ accepted: Math.min(n, 64), rejected: Math.max(0, n - 64) });
      expect(result.accepted + result.rejected).toBe(n);
      expect(inventory.GetSlots()[0].count).toBe(Math.min(n, 64));
    }
  });

  it('STK-02: the 64th item fills the slot exactly; the 65th is reported, never thrown (AC-1, AC-2)', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Stone, 63);

    // Act — one item fits exactly, the next has no room anywhere.
    const fillsExactly = inventory.Add(ItemIds.Stone, 1);
    const overflow = inventory.Add(ItemIds.Stone, 1);

    // Assert
    expect(fillsExactly).toEqual({ accepted: 1, rejected: 0 });
    expect(inventory.GetSlots()[0].count).toBe(64);
    expect(() => inventory.Add(ItemIds.Stone, 1)).not.toThrow();
    expect(overflow).toEqual({ accepted: 0, rejected: 1 });
  });

  it('STK-03: overflow splits partial → empty across slots (Q1 resolved policy)', () => {
    // Arrange — slot0 partial 63, slot1 empty.
    const inventory = new Inventory(2);
    inventory.Add(ItemIds.Stone, 63);

    // Act — 3 more: 1 tops the partial to 64, 2 open the empty slot.
    const result = inventory.Add(ItemIds.Stone, 3);

    // Assert
    expect(result).toEqual({ accepted: 3, rejected: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0]).toEqual({ itemType: ItemIds.Stone, count: 64 });
    expect(slots[1]).toEqual({ itemType: ItemIds.Stone, count: 2 });
  });

  it('STK-04: partials-before-empties dominates index order; full foreign slots are skipped in both passes', () => {
    // Arrange — reachable [Wood 64, Stone 30, empty]: Wood fills s0 (64),
    // Stone opens s1 as a partial, s2 stays empty.
    const inventory = new Inventory(3);
    inventory.Add(ItemIds.Planks, 64);   // s0: Wood 64 (full, foreign for Stone)
    inventory.Add(ItemIds.Stone, 30);  // s1: Stone 30 (partial)
                                     // s2: empty

    // Act — 40 Stone: the partial s1 (higher index) fills to 64 FIRST (+34),
    // then the empty s2 (+6); the full foreign Wood slot is skipped.
    const result = inventory.Add(ItemIds.Stone, 40);

    // Assert — if empties came first or index order dominated, s2 would hold
    // 40; instead the partial absorbed the bulk: ordering pinned.
    expect(result).toEqual({ accepted: 40, rejected: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0]).toEqual({ itemType: ItemIds.Planks, count: 64 });
    expect(slots[1]).toEqual({ itemType: ItemIds.Stone, count: 64 });
    expect(slots[2]).toEqual({ itemType: ItemIds.Stone, count: 6 });
  });

  it('STK-05: multi-partial ascending fill, then the lowest empty (reachable equivalent)', () => {
    // Arrange — the literal [empty, 60, empty, 62] layout is unreachable via
    // the public API (a same-type add always tops the single partial first;
    // removal drains ascending). Reachable equivalent with two partials and
    // empties on both sides: fill three slots, then drain the lowest.
    const inventory = new Inventory(4);
    inventory.Add(ItemIds.Stone, 64);     // s0: Stone 64
    inventory.Add(ItemIds.Stone, 64);     // s1: Stone 64
    inventory.Add(ItemIds.Stone, 62);     // s2: Stone 62
    inventory.Remove(ItemIds.Stone, 104); // s0 fully drained, s1 → 24
    // State: [empty, Stone 24, Stone 62, empty].

    // Act — 80 Stone: s1 +40 → 64 (ascending partial pass), s2 +2 → 64, then
    // the lowest empty s0 takes the remaining 38 (empties pass, ascending).
    const result = inventory.Add(ItemIds.Stone, 80);

    // Assert — the ordering guarantees STK-05 pins: ascending within the
    // partial pass, partials before empties, lowest empty first.
    expect(result).toEqual({ accepted: 80, rejected: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0]).toEqual({ itemType: ItemIds.Stone, count: 38 });
    expect(slots[1]).toEqual({ itemType: ItemIds.Stone, count: 64 });
    expect(slots[2]).toEqual({ itemType: ItemIds.Stone, count: 64 });
    expect(slots[3]).toEqual({ itemType: null, count: 0 });
  });

  it('STK-06: zero remaining capacity — reported, never thrown, counts unchanged', () => {
    // Arrange — [full Stone 64, partial Wood 10]: no Stone capacity anywhere.
    const inventory = new Inventory(2);
    inventory.Add(ItemIds.Stone, 64);
    inventory.Add(ItemIds.Planks, 10);

    // Act
    const result = inventory.Add(ItemIds.Stone, 5);

    // Assert — the full same-type slot and the foreign partial are both
    // skipped; the remainder is reported.
    expect(result).toEqual({ accepted: 0, rejected: 5 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: ItemIds.Stone, count: 64 },
      { itemType: ItemIds.Planks, count: 10 },
    ]);
  });

  it('STK-07: overflow never enters a foreign partial slot', () => {
    // Arrange — [full Stone 64, partial Wood 10, empty].
    const inventory = new Inventory(3);
    inventory.Add(ItemIds.Stone, 64);
    inventory.Add(ItemIds.Planks, 10);

    // Act
    const result = inventory.Add(ItemIds.Stone, 5);

    // Assert — lands only in the empty slot; the Wood slot is untouched.
    expect(result).toEqual({ accepted: 5, rejected: 0 });
    const slots = inventory.GetSlots();
    expect(slots[0]).toEqual({ itemType: ItemIds.Stone, count: 64 });
    expect(slots[1]).toEqual({ itemType: ItemIds.Planks, count: 10 });
    expect(slots[2]).toEqual({ itemType: ItemIds.Stone, count: 5 });
  });

  it('STK-08: removing exactly the stack clears the slot — decremented to zero, never implicitly whole-removed', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Stone, 64);

    // Act
    const result = inventory.Remove(ItemIds.Stone, 64);

    // Assert — the slot emptied because its count reached 0.
    expect(result).toEqual({ removed: 64, missing: 0 });
    expect(inventory.GetSlots()[0]).toEqual({ itemType: null, count: 0 });
  });

  it('STK-09: over-removal clamps to the available count — never negative, never thrown (AC-3)', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Stone, 64);

    // Act
    const result = inventory.Remove(ItemIds.Stone, 65);

    // Assert
    expect(result).toEqual({ removed: 64, missing: 1 });
    expect(inventory.GetSlots()[0]).toEqual({ itemType: null, count: 0 });
  });

  it('STK-10: over-removal across slots reports the shortage; every matching slot drains', () => {
    // Arrange — [Stone 64, Stone 30] (the second add opens a new stack).
    const inventory = new Inventory(2);
    inventory.Add(ItemIds.Stone, 64);
    inventory.Add(ItemIds.Stone, 30);

    // Act
    const result = inventory.Remove(ItemIds.Stone, 100);

    // Assert — 94 available, 6 reported missing.
    expect(result).toEqual({ removed: 94, missing: 6 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
    ]);
  });

  it('STK-10b: multi-slot removal drains in ascending index order (observability pin)', () => {
    // Arrange — [Stone 64, Stone 30].
    const inventory = new Inventory(2);
    inventory.Add(ItemIds.Stone, 64);
    inventory.Add(ItemIds.Stone, 30);

    // Act — 70: s0 gives its full 64 and clears, s1 gives 6.
    const result = inventory.Remove(ItemIds.Stone, 70);

    // Assert — the lower index drained first (INV-11 heritage, CAV-020 pin).
    expect(result).toEqual({ removed: 70, missing: 0 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: null, count: 0 },
      { itemType: ItemIds.Stone, count: 24 },
    ]);
  });

  it('STK-11: remove boundary sweep on a 64-stack — qty 0/1/63/64/65 (AC-3, AC-6)', () => {
    // Arrange + Act + Assert — table-driven; every row starts from a full
    // 64-stack, so removed is clamped at 64 and missing carries the excess.
    const cases = [0, 1, 63, 64, 65];
    for (const qty of cases) {
      const inventory = new Inventory(1);
      inventory.Add(ItemIds.Stone, 64);
      const result = inventory.Remove(ItemIds.Stone, qty);

      expect(result).toEqual({ removed: Math.min(qty, 64), missing: Math.max(0, qty - 64) });
      expect(result.removed + result.missing).toBe(qty);
      expect(inventory.GetSlots()[0].count).toBe(64 - Math.min(qty, 64));
    }

    // qty 1 leaves 63 with the type retained; qty 0 is a no-op returning zeros.
    const survivor = new Inventory(1);
    survivor.Add(ItemIds.Stone, 64);
    survivor.Remove(ItemIds.Stone, 1);
    expect(survivor.GetSlots()[0]).toEqual({ itemType: ItemIds.Stone, count: 63 });

    const noop = new Inventory(1);
    noop.Add(ItemIds.Stone, 64);
    expect(noop.Remove(ItemIds.Stone, 0)).toEqual({ removed: 0, missing: 0 });
    expect(noop.GetSlots()[0].count).toBe(64);
  });

  it('STK-12: slot survival at the boundary — removing 5 from 64 leaves 59 with the type retained (AC-3)', () => {
    // Arrange
    const inventory = new Inventory(1);
    inventory.Add(ItemIds.Stone, 64);

    // Act
    const result = inventory.Remove(ItemIds.Stone, 5);

    // Assert — a whole stack is never implicitly removed.
    expect(result).toEqual({ removed: 5, missing: 0 });
    expect(inventory.GetSlots()[0]).toEqual({ itemType: ItemIds.Stone, count: 59 });
  });
});
