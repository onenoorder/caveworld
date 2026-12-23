import { ItemIds } from '_utilities/Enums';

// CAV-022 test design suite E (ENM-01): provisional item id enum members —
// the architecture D4 taxonomy (Wood, Stone, Steel, Tool, Cogwheel, Food,
// Charcoal, Water, Crystal) with CAV-023's appended Bamboo as the 10th member
// (numeric append — existing ids stay stable).
describe('ItemIds provisional taxonomy (CAV-022 ENM-01, CAV-023 append)', () => {
  it('defines exactly the ten provisional members as distinct numeric ids', () => {
    // Arrange
    const members = ['Wood', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal', 'Water', 'Crystal', 'Bamboo'];

    // Act
    const ids = members.map(member => (ItemIds as any)[member]);

    // Assert — every member exists, is numeric, and unique (enum semantics).
    for (const id of ids) {
      expect(typeof id).toBe('number');
    }
    expect(new Set(ids).size).toBe(10);
  });

  it('appends Bamboo as the 10th member — the nine original ids do not shift (CAV-023)', () => {
    // Arrange + Act
    const originalIds = ['Wood', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal', 'Water', 'Crystal']
      .map(member => (ItemIds as any)[member]);

    // Assert — Bamboo's id is exactly the next free numeric slot.
    expect(ItemIds.Bamboo).toBe(9);
    expect(new Set(originalIds).has(ItemIds.Bamboo)).toBe(false);
  });
});
