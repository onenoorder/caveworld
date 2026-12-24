import { Inventory } from './Inventory';
import { ItemIds } from '_utilities/Enums';

// CAV-027 test design suite ING: per-slot kind gating (architecture D4) — the
// Woodworks input/output discipline is enforced by the domain slot rules
// themselves. An undefined/omitted entry keeps the any-kind behavior, so every
// existing inventory is unchanged (risk R4 regression surface).
describe('Inventory kind gating (CAV-027 ING)', () => {
  it('ING-01: no allowedKinds keeps the any-kind behavior — every slot accepts anything', () => {
    // Arrange
    const inventory = new Inventory(2);

    // Act + Assert — mixed kinds coexist exactly as before this story.
    expect(inventory.Add(ItemIds.Planks, 5)).toEqual({ accepted: 5, rejected: 0 });
    expect(inventory.Add(ItemIds.Stone, 5)).toEqual({ accepted: 5, rejected: 0 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: ItemIds.Planks, count: 5 },
      { itemType: ItemIds.Stone, count: 5 },
    ]);
  });

  it('ING-02: input slots accept only the input kind — a foreign kind is rejected whole (AC-8)', () => {
    // Arrange — the Woodworks layout: 2 Log slots + 2 Planks slots.
    const inventory = new Inventory(4, [ItemIds.Log, ItemIds.Log, ItemIds.Planks, ItemIds.Planks]);

    // Act — Stone has no gate-open slot anywhere.
    const result = inventory.Add(ItemIds.Stone, 3);

    // Assert — nothing was partially written.
    expect(result).toEqual({ accepted: 0, rejected: 3 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
    ]);
  });

  it('ING-03: output slots accept only the output kind — Log cannot enter a Planks slot (AC-8)', () => {
    // Arrange
    const inventory = new Inventory(4, [ItemIds.Log, ItemIds.Log, ItemIds.Planks, ItemIds.Planks]);

    // Act — Log routes to input rows only, in index order.
    const result = inventory.Add(ItemIds.Log, 3);

    // Assert — Log stacks into input row 0; output rows untouched.
    expect(result).toEqual({ accepted: 3, rejected: 0 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: ItemIds.Log, count: 3 },
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
    ]);
  });

  it('ING-04: a routed add respects the 64 cap and partials-first inside its kind group', () => {
    // Arrange
    const inventory = new Inventory(4, [ItemIds.Log, ItemIds.Log, ItemIds.Planks, ItemIds.Planks]);
    inventory.Add(ItemIds.Log, 60); // input slot 0 → 60/64

    // Act — 8 more: 4 fill slot 0, 4 open slot 1 (output rows stay closed).
    const result = inventory.Add(ItemIds.Log, 8);

    // Assert
    expect(result).toEqual({ accepted: 8, rejected: 0 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: ItemIds.Log, count: 64 },
      { itemType: ItemIds.Log, count: 4 },
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
    ]);
  });

  it('ING-05: a gated add beyond the kind group capacity reports the remainder', () => {
    // Arrange — both Planks slots saturated.
    const inventory = new Inventory(4, [ItemIds.Log, ItemIds.Log, ItemIds.Planks, ItemIds.Planks]);
    inventory.Add(ItemIds.Planks, 128);

    // Act — one more Planks: the output group is full, input rows are Log-gated.
    const result = inventory.Add(ItemIds.Planks, 1);

    // Assert
    expect(result).toEqual({ accepted: 0, rejected: 1 });
  });

  it('ING-06: CanAccept sees only the matching kind group', () => {
    // Arrange — one output slot holds 64; the other output slot is empty.
    const inventory = new Inventory(4, [ItemIds.Log, ItemIds.Log, ItemIds.Planks, ItemIds.Planks]);
    inventory.Add(ItemIds.Planks, 64);

    // Act + Assert — Planks capacity = the one empty output slot (64); Log
    // capacity = both input slots (128); Stone has no gate-open slot.
    expect(inventory.CanAccept(ItemIds.Planks, 64)).toBe(64);
    expect(inventory.CanAccept(ItemIds.Log, 1)).toBe(128);
    expect(inventory.CanAccept(ItemIds.Stone, 1)).toBe(0);
  });

  it('ING-07: Remove drains only the kind group — a gated slot is never touched', () => {
    // Arrange
    const inventory = new Inventory(4, [ItemIds.Log, ItemIds.Log, ItemIds.Planks, ItemIds.Planks]);
    inventory.Add(ItemIds.Log, 10);
    inventory.Add(ItemIds.Planks, 16);

    // Act
    const result = inventory.Remove(ItemIds.Log, 4);

    // Assert — Planks rows untouched.
    expect(result).toEqual({ removed: 4, missing: 0 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: ItemIds.Log, count: 6 },
      { itemType: null, count: 0 },
      { itemType: ItemIds.Planks, count: 16 },
      { itemType: null, count: 0 },
    ]);
  });

  it('ING-08: null entries inside an otherwise-gated list stay any-kind', () => {
    // Arrange — mixed gate list (a future recipe with a spare any-kind row);
    // the ungated entry keeps the any-kind behavior (undefined or null).
    const inventory = new Inventory(3, [ItemIds.Log, null, ItemIds.Planks]);

    // Act + Assert — the null middle row accepts Stone (any kind).
    expect(inventory.Add(ItemIds.Stone, 2)).toEqual({ accepted: 2, rejected: 0 });
    expect(inventory.GetSlots()[1]).toEqual({ itemType: ItemIds.Stone, count: 2 });
  });

  it('ING-09: the Woodworks-shaped gating accepts the produced quantity exactly (AC-2 wiring)', () => {
    // Arrange — the real layout, holding one input log.
    const inventory = new Inventory(4, [ItemIds.Log, ItemIds.Log, ItemIds.Planks, ItemIds.Planks]);
    inventory.Add(ItemIds.Log, 1);

    // Act — one log's yield at the boundary.
    const removed = inventory.Remove(ItemIds.Log, 1);
    const added = inventory.Add(ItemIds.Planks, 4);

    // Assert — the log leaves the input group, the planks land in the output
    // group; conservation holds on both sides.
    expect(removed).toEqual({ removed: 1, missing: 0 });
    expect(added).toEqual({ accepted: 4, rejected: 0 });
    expect(inventory.GetSlots()).toEqual([
      { itemType: null, count: 0 },
      { itemType: null, count: 0 },
      { itemType: ItemIds.Planks, count: 4 },
      { itemType: null, count: 0 },
    ]);
  });
});
