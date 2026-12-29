import { ItemIds } from '_utilities/Enums';

// CAV-022 test design suite E (ENM-01): provisional item id enum members —
// the architecture D4 taxonomy (Planks, Stone, Steel, Tool, Cogwheel, Food,
// Charcoal, Water, Crystal) with CAV-023's appended Bamboo as the 10th member
// (numeric append — existing ids stay stable). CAV-027 (D1): Wood renames to
// Planks (member-name only — id 0 unchanged) and Log is appended as the 11th
// member (id 10, the production input).
describe('ItemIds provisional taxonomy (CAV-022 ENM-01, CAV-023/027 appends)', () => {
  it('defines exactly the eleven provisional members as distinct numeric ids', () => {
    // Arrange
    const members = ['Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal', 'Water', 'Crystal', 'Bamboo', 'Log'];

    // Act
    const ids = members.map(member => (ItemIds as any)[member]);

    // Assert — every member exists, is numeric, and unique (enum semantics).
    for (const id of ids) {
      expect(typeof id).toBe('number');
    }
    expect(new Set(ids).size).toBe(11);
  });

  it('appends Log as the 11th member and keeps the numeric ids stable across the Wood→Planks rename (CAV-027)', () => {
    // Arrange + Act
    const stableIds = ['Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal', 'Water', 'Crystal', 'Bamboo']
      .map(member => (ItemIds as any)[member]);

    // Assert — Log's id is exactly the next free numeric slot; Planks keeps
    // id 0 (phase-2 serialization stable); no id shifted with the rename.
    expect(ItemIds.Planks).toBe(0);
    expect(ItemIds.Bamboo).toBe(9);
    expect(ItemIds.Log).toBe(10);
        expect(new Set(stableIds).size).toBe(10);
  });
});

// CAV-030 test design (architecture D4): the append-only tail invariant.
// Pre-existing ids are snapshotted; the new members are asserted by the tail
// property, never by absolute id, so a parallel append (CAV-028's Brick)
// stacks cleanly at merge in either landing order.
describe('ItemIds CAV-030 appends (Coal, Iron)', () => {
  // The pre-existing members at the time of the CAV-030 append.
  const PRE_EXISTING = ['Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal', 'Water', 'Crystal', 'Bamboo', 'Log'];
  const APPENDED = ['Coal', 'Iron'];

  it('TC-E1: keeps every pre-existing id stable and appends Coal/Iron strictly after all of them', () => {
    // Arrange - the pre-append snapshot (CAV-022/023/027 pins: ids 0..10).
    const snapshot: Record<string, number> = {
      Planks: 0, Stone: 1, Steel: 2, Tool: 3, Cogwheel: 4, Food: 5,
      Charcoal: 6, Water: 7, Crystal: 8, Bamboo: 9, Log: 10,
    };

    // Act
    const preIds = PRE_EXISTING.map(member => (ItemIds as any)[member]);
    const tailIds = APPENDED.map(member => (ItemIds as any)[member]);

    // Assert - no pre-existing member shifted...
    PRE_EXISTING.forEach((member, i) => expect(preIds[i]).toBe(snapshot[member]));
    // ...and both new members sit strictly after the entire pre-existing id
    // range (the tail property - holds whichever append lands first).
    const maxPre = Math.max(...preIds);
    for (const id of tailIds) {
      expect(Number.isInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(maxPre);
    }
  });

  it('TC-E2: Coal and Iron are distinct members and distinct from Charcoal (conflation guard)', () => {
    // Arrange + Act - the three coal-family ids must not conflate.
    const ids = [...APPENDED, 'Charcoal'].map(member => (ItemIds as any)[member]);

    // Assert - Coal is a NEW member, not the existing Charcoal
    // (architecture D4 naming note); Iron is distinct from both.
    expect(new Set(ids).size).toBe(3);
    expect(ItemIds.Coal).not.toBe(ItemIds.Charcoal);
    expect(ItemIds.Iron).not.toBe(ItemIds.Charcoal);
    expect(ItemIds.Coal).not.toBe(ItemIds.Iron);
  });
});
