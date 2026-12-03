import { GetSlotStatus, Slot, SlotStatus, STACK_SIZE_LIMIT } from './IInventory';
import { ItemIds } from '_utilities/Enums';

// CAV-020 test design suite B (STS-01..STS-04): the pure-type contract file —
// status derivation boundaries, SlotStatus runtime values, the STACK_SIZE_LIMIT
// pin. Invoking these also satisfies the functions gate for IInventory.tsx's
// new executable lines (enum + GetSlotStatus) — the pool entry already exists
// (CAV-022 §6, ratchet). Pure module — no doubles needed.

describe('IInventory slot status derivation (CAV-020 STS)', () => {
  it('STS-01: GetSlotStatus boundary table — empty / 1 / 63 / 64 (AC-4, AC-6)', () => {
    // Arrange — the four boundary slots the story names.
    const cases: { slot: Slot, expected: SlotStatus }[] = [
      { slot: { itemType: null, count: 0 }, expected: SlotStatus.Empty },
      { slot: { itemType: ItemIds.Stone, count: 1 }, expected: SlotStatus.Partial },
      { slot: { itemType: ItemIds.Stone, count: 63 }, expected: SlotStatus.Partial },
      { slot: { itemType: ItemIds.Stone, count: 64 }, expected: SlotStatus.Full },
    ];

    // Act + Assert — table-driven; count drives the derivation.
    for (const { slot, expected } of cases) {
      expect(GetSlotStatus(slot)).toBe(expected);
    }
  });

  it('STS-02: defensive derivation — illegal states fail safe, never an exception (S1)', () => {
    // Arrange — {Stone,0} and {Stone,65} violate the null ⇔ 0 invariant but
    // must still derive without throwing.
    const typedEmpty: Slot = { itemType: ItemIds.Stone, count: 0 };
    const overFull: Slot = { itemType: ItemIds.Stone, count: 65 };

    // Act + Assert — count drives; illegal states cannot crash the read path.
    expect(() => GetSlotStatus(typedEmpty)).not.toThrow();
    expect(GetSlotStatus(typedEmpty)).toBe(SlotStatus.Empty);
    expect(GetSlotStatus(overFull)).toBe(SlotStatus.Full);
  });

  it('STS-03: SlotStatus runtime values are the string labels empty/partial/full (CAV-021 contract)', () => {
    // Arrange + Act + Assert — the panel consumes these exact labels.
    expect(SlotStatus.Empty).toBe('empty');
    expect(SlotStatus.Partial).toBe('partial');
    expect(SlotStatus.Full).toBe('full');
  });

  it('STS-04: STACK_SIZE_LIMIT is fixed at 64 and drives the 63↔64 status flip (AC-1, S2)', () => {
    // Arrange — the same item type at the two sides of the cap boundary.
    const partial: Slot = { itemType: ItemIds.Stone, count: STACK_SIZE_LIMIT - 1 };
    const full: Slot = { itemType: ItemIds.Stone, count: STACK_SIZE_LIMIT };

    // Act
    const beforeCap = GetSlotStatus(partial);
    const atCap = GetSlotStatus(full);

    // Assert — the named constant the story fixes, and the flip it controls.
    expect(STACK_SIZE_LIMIT).toBe(64);
    expect(beforeCap).not.toBe(atCap);
    expect(beforeCap).toBe(SlotStatus.Partial);
    expect(atCap).toBe(SlotStatus.Full);
  });
});
