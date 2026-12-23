import { Vector3 } from 'three';
import { InventoryService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { SmallStorageHouse } from '_buildings/index';
import { WithdrawGoodsGoal } from './WithdrawGoodsGoal';

// CAV-023 test design suite WGG: the withdrawal leaf — one Withdraw call at
// the storage once the dwarf stands there; clamps to real stock; never acts
// before arrival. Real InventoryService over a real storage (the CAV-019
// carried seam composed, never mocked).

function makeStorageWithStock(item: ItemIds, qty: number): SmallStorageHouse {
  const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
  storage.state = 4;
  InventoryService.Instance.Add(storage, item, qty);
  return storage;
}

function makeDwarf(x: number, y: number) {
  return { position: new Vector3(x, y, 0), carriedItem: null, carriedCount: 0 } as any;
}

describe('WithdrawGoodsGoal (CAV-023 WGG)', () => {
  beforeEach(() => {
    InventoryService.Setup();
  });

  it('WGG-01: withdraws the requested qty once the dwarf stands at the storage', () => {
    // Arrange
    const storage = makeStorageWithStock(ItemIds.Bamboo, 10);
    const dwarf = makeDwarf(4, 4);
    const target = new Vector3(4, 4, 0);
    const goal = new WithdrawGoodsGoal(dwarf, storage, ItemIds.Bamboo, 6, target);

    // Act — one Run past the action threshold with the dwarf on the cell.
    goal.Run(0.3);

    // Assert — the carry window received the goods; the stock shrank.
    expect(goal.completed).toBe(true);
    expect(goal.withdrawn).toBe(6);
    expect(dwarf.carriedItem).toBe(ItemIds.Bamboo);
    expect(dwarf.carriedCount).toBe(6);
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(4);
  });

  it('WGG-02: clamps to the stock that actually exists (short stock, never a throw)', () => {
    // Arrange
    const storage = makeStorageWithStock(ItemIds.Stone, 2);
    const dwarf = makeDwarf(4, 4);
    const goal = new WithdrawGoodsGoal(dwarf, storage, ItemIds.Stone, 6, new Vector3(4, 4, 0));

    // Act
    goal.Run(0.3);

    // Assert — the leg ends with what was available; the shortage is the
    // caller's signal to regenerate (GoodsPrepJob's self-healing).
    expect(goal.completed).toBe(true);
    expect(goal.withdrawn).toBe(2);
    expect(dwarf.carriedCount).toBe(2);
    expect(InventoryService.Instance.Count(storage, ItemIds.Stone)).toBe(0);
  });

  it('WGG-03: does not act before the dwarf arrives at the storage cell', () => {
    // Arrange
    const storage = makeStorageWithStock(ItemIds.Bamboo, 10);
    const dwarf = makeDwarf(0, 0);
    const goal = new WithdrawGoodsGoal(dwarf, storage, ItemIds.Bamboo, 6, new Vector3(4, 4, 0));

    // Act — several ticks while the dwarf is still elsewhere.
    goal.Run(0.3);
    goal.Run(0.3);

    // Assert — nothing withdrawn, goal stays open for the next tick.
    expect(goal.completed).toBe(false);
    expect(goal.withdrawn).toBe(0);
    expect(dwarf.carriedCount).toBe(0);
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(10);
  });

  it('WGG-04: the dwarf standing on the storage with zero stock withdraws nothing', () => {
    // Arrange — a built but empty storage; the dwarf arrives anyway.
    const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
    storage.state = 4;
    const dwarf = makeDwarf(4, 4);
    const goal = new WithdrawGoodsGoal(dwarf, storage, ItemIds.Bamboo, 6, new Vector3(4, 4, 0));

    // Act
    goal.Run(0.3);

    // Assert — the goal completes with moved = 0 (short stock, never a throw).
    expect(goal.completed).toBe(true);
    expect(goal.withdrawn).toBe(0);
    expect(dwarf.carriedCount).toBe(0);
    // The action-goal naming precedent (ConstructScaffoldGoal).
    expect(goal.GetName()).toBe('Idle');
  });
});
