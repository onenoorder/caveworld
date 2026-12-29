import { ItemIds } from '_utilities/Enums';

// CAV-022 test design suite E (ENM-01): provisional item id enum members —
// the architecture D4 taxonomy (Planks, Stone, Steel, Tool, Cogwheel, Food,
// Charcoal, Water, Crystal) with CAV-023's appended Bamboo as the 10th member
// (numeric append — existing ids stay stable). CAV-027 (D1): Wood renames to
// Planks (member-name only — id 0 unchanged) and Log is appended as the 11th
// member (id 10, the production input). CAV-028 (D3): Brick is appended as
// the 12th member (id 11, after Log — the as-built append-only convention;
// the story's "after Bamboo" wording predates the Log append): the
// Stoneworks production output.
describe('ItemIds provisional taxonomy (CAV-022 ENM-01, CAV-023/027/028 appends)', () => {
  it('defines exactly the twelve provisional members as distinct numeric ids', () => {
    // Arrange
    const members = ['Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal', 'Water', 'Crystal', 'Bamboo', 'Log', 'Brick'];

    // Act
    const ids = members.map(member => (ItemIds as any)[member]);

    // Assert — every member exists, is numeric, and unique (enum semantics).
    for (const id of ids) {
      expect(typeof id).toBe('number');
    }
    expect(new Set(ids).size).toBe(12);
  });

  it('appends Brick as the 12th member and keeps every pre-existing numeric id stable (TC-E1, CAV-028)', () => {
    // Arrange + Act
    const stableIds = ['Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal', 'Water', 'Crystal', 'Bamboo', 'Log']
      .map(member => (ItemIds as any)[member]);

    // Assert — Brick's id is exactly the next free numeric slot; every
    // pre-existing id is untouched (phase-2 serialization stable).
    expect(ItemIds.Planks).toBe(0);
    expect(ItemIds.Stone).toBe(1);
    expect(ItemIds.Bamboo).toBe(9);
    expect(ItemIds.Log).toBe(10);
    expect(ItemIds.Brick).toBe(11);
    expect(new Set(stableIds).size).toBe(11);
  });
});
