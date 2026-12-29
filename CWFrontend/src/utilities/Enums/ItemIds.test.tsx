import { ItemIds } from '_utilities/Enums';

// CAV-022 test design suite E (ENM-01): provisional item id enum members —
// the architecture D4 taxonomy with append-only additions through CAV-030.
describe('ItemIds provisional taxonomy (CAV-022 ENM-01, CAV-023/027/028/030 appends)', () => {
  it('defines fourteen distinct numeric members', () => {
    const members = [
      'Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal',
      'Water', 'Crystal', 'Bamboo', 'Log', 'Brick', 'Coal', 'Iron',
    ];
    const ids = members.map(member => (ItemIds as any)[member]);

    for (const id of ids) {
      expect(typeof id).toBe('number');
    }
    expect(new Set(ids).size).toBe(14);
  });

  it('appends Brick after Log and preserves the existing ids (CAV-028)', () => {
    const stableIds = [
      'Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal',
      'Water', 'Crystal', 'Bamboo', 'Log',
    ].map(member => (ItemIds as any)[member]);

    expect(ItemIds.Planks).toBe(0);
    expect(ItemIds.Stone).toBe(1);
    expect(ItemIds.Bamboo).toBe(9);
    expect(ItemIds.Log).toBe(10);
    expect(ItemIds.Brick).toBe(11);
    expect(new Set(stableIds).size).toBe(11);
  });
});

// CAV-030: appended ids are checked by their tail property so a parallel
// append (such as Brick) remains stable regardless of merge order.
describe('ItemIds CAV-030 appends (Coal, Iron)', () => {
  const PRE_EXISTING = [
    'Planks', 'Stone', 'Steel', 'Tool', 'Cogwheel', 'Food', 'Charcoal',
    'Water', 'Crystal', 'Bamboo', 'Log', 'Brick',
  ];
  const APPENDED = ['Coal', 'Iron'];

  it('keeps pre-existing ids stable and appends Coal/Iron after them', () => {
    const snapshot: Record<string, number> = {
      Planks: 0, Stone: 1, Steel: 2, Tool: 3, Cogwheel: 4, Food: 5,
      Charcoal: 6, Water: 7, Crystal: 8, Bamboo: 9, Log: 10, Brick: 11,
    };
    const preIds = PRE_EXISTING.map(member => (ItemIds as any)[member]);
    const tailIds = APPENDED.map(member => (ItemIds as any)[member]);

    PRE_EXISTING.forEach((member, i) => expect(preIds[i]).toBe(snapshot[member]));
    const maxPre = Math.max(...preIds);
    for (const id of tailIds) {
      expect(Number.isInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(maxPre);
    }
  });

  it('keeps Coal and Iron distinct from each other and Charcoal', () => {
    const ids = [...APPENDED, 'Charcoal'].map(member => (ItemIds as any)[member]);

    expect(new Set(ids).size).toBe(3);
    expect(ItemIds.Coal).not.toBe(ItemIds.Charcoal);
    expect(ItemIds.Iron).not.toBe(ItemIds.Charcoal);
    expect(ItemIds.Coal).not.toBe(ItemIds.Iron);
  });
});
