import { Vector3 } from 'three';
import { InventoryService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { Inventory } from '_buildings/inventory/Inventory';
import { DepositStagedGoal } from './DepositStagedGoal';

// CAV-023 test design suite DPO: the staging deposit leaf — one
// DepositToInventory call into the job-owned staging inventory once the
// dwarf stands at the site; a partial accept (staging nearly full) leaves
// the remainder carried — no loss, no duplication.

function makeDwarfCarrying(item: ItemIds, count: number, x: number, y: number) {
  return { position: new Vector3(x, y, 0), carriedItem: item, carriedCount: count } as any;
}

describe('DepositStagedGoal (CAV-023 DPO)', () => {
  beforeEach(() => {
    InventoryService.Setup();
  });

  it('DPO-01: deposits the full carry into staging once the dwarf stands at the target', () => {
    // Arrange
    const staging = new Inventory(2);
    const dwarf = makeDwarfCarrying(ItemIds.Bamboo, 5, 8, 8);
    const goal = new DepositStagedGoal(dwarf, staging, new Vector3(8, 8, 0));

    // Act
    goal.Run(0.3);

    // Assert — staging holds the goods; the dwarf's carry is cleared (I1).
    expect(goal.completed).toBe(true);
    expect(goal.deposited).toBe(5);
    expect(staging.GetSlots()[0]).toEqual({ itemType: ItemIds.Bamboo, count: 5 });
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('DPO-02: a partial accept leaves the remainder carried (over-delivery edge)', () => {
    // Arrange — staging capacity is 2 slots; 6 Bamboo are already staged in
    // the first, so only 58 more fit before the second slot is the last free
    // one. Simpler edge: a 1-slot staging holding 60 takes at most 4.
    const staging = new Inventory(1);
    staging.Add(ItemIds.Stone, 60);
    const dwarf = makeDwarfCarrying(ItemIds.Stone, 10, 3, 3);
    const goal = new DepositStagedGoal(dwarf, staging, new Vector3(3, 3, 0));

    // Act
    goal.Run(0.3);

    // Assert — exactly the free capacity landed; the remainder stays carried.
    expect(goal.completed).toBe(true);
    expect(goal.deposited).toBe(4);
    expect(staging.GetSlots()[0].count).toBe(64);
    expect(dwarf.carriedItem).toBe(ItemIds.Stone);
    expect(dwarf.carriedCount).toBe(6);
  });

  it('DPO-03: does not act before the dwarf arrives at the target cell', () => {
    // Arrange
    const staging = new Inventory(2);
    const dwarf = makeDwarfCarrying(ItemIds.Bamboo, 5, 0, 0);
    const goal = new DepositStagedGoal(dwarf, staging, new Vector3(8, 8, 0));

    // Act — ticks while the dwarf is still en route.
    goal.Run(0.3);
    goal.Run(0.3);

    // Assert
    expect(goal.completed).toBe(false);
    expect(goal.deposited).toBe(0);
    expect(dwarf.carriedCount).toBe(5);
    expect(staging.GetSlots()[0].count).toBe(0);
  });

  it('DPO-04: an empty-handed dwarf deposits nothing (the no-carry edge)', () => {
    // Arrange — the dwarf stands at the site carrying nothing.
    const staging = new Inventory(2);
    const dwarf = makeDwarfCarrying(null as any, 0, 8, 8);
    const goal = new DepositStagedGoal(dwarf, staging, new Vector3(8, 8, 0));

    // Act
    goal.Run(0.3);

    // Assert — the goal completes with moved = 0; nothing mutated.
    expect(goal.completed).toBe(true);
    expect(goal.deposited).toBe(0);
    expect(staging.GetSlots()[0].count).toBe(0);
    // The action-goal naming precedent (ConstructScaffoldGoal).
    expect(goal.GetName()).toBe('Idle');
  });
});
