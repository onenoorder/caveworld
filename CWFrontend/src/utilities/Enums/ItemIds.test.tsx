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
