import { Vector3 } from 'three';
import { EntityService, MapService, InventoryService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { SmallStorageHouse, TinyHouse } from '_buildings/index';
import { Inventory } from '_buildings/inventory/Inventory';
import { DeliverGoodsGoal } from './DeliverGoodsGoal';

// CAV-023 test design suite DGG: the storage→site delivery leg. Three
// assertions carry the suite: wait-poll with no stock (AC-7 — no mutation,
// no completion, zero movement), the complete leg over a real storage and
// real MapService.paths double, and multi-leg partial stock (a short storage
// yields a shorter carry — conservation).

function makeDwarf(x: number, y: number) {
  return { position: new Vector3(x, y, 0), carriedItem: null as any, carriedCount: 0, velocity: new Vector3(), speed: new Vector3(1, 1, 1), maxSpeed: new Vector3(1, 1, 1), direction: new Vector3(1, 0, 0), velocityCalculate: new Vector3(), rotation: 0 } as any;
}

function setupPathDouble() {
  (MapService as any).Instance = {
    paths: {
      ShortestUnweightedPath: jest.fn((from: Vector3, to: Vector3) => [
        { position: from.clone(), EqualsPosition: (p: Vector3) => p.x === from.x && p.y === from.y },
        { position: to.clone(), EqualsPosition: (p: Vector3) => p.x === to.x && p.y === to.y },
      ]),
    },
  };
}

describe('DeliverGoodsGoal (CAV-023 DGG)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
  });

  it('DGG-01: with no storage holding stock, the leg waits — no mutation, no completion', () => {
    // Arrange — an empty storage registered; nothing holds Bamboo.
    const emptyStorage = new SmallStorageHouse(new Vector3(4, 4, 0));
    emptyStorage.state = 4;
    EntityService.Instance.buildings.push(emptyStorage);

    const staging = new Inventory(2);
    const dwarf = makeDwarf(0, 0);
    const site = new TinyHouse(new Vector3(8, 8, 0));
    const goal = new DeliverGoodsGoal(dwarf, ItemIds.Bamboo, 6, staging, site);

    // Act — wait-poll ticks.
    goal.Run(0.016);
    goal.Run(0.016);

    // Assert — still waiting; nothing staged; zero movement returned.
    expect(goal.completed).toBe(false);
    expect(goal.legsPushed).toBe(false);
    expect(dwarf.carriedCount).toBe(0);
    const returnValue = goal.Run(0.016);
    expect(returnValue.x).toBe(0);
    expect(returnValue.y).toBe(0);
  });

  it('DGG-02: delivers a full leg — storage withdraw, site deposit, staging written', () => {
    // Arrange — one built storage holding exactly the leg's qty; the dwarf
    // starts ON the storage cell so both leaf actions fire immediately and
    // the walks are position-true no-ops.
    const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Bamboo, 6);
    EntityService.Instance.buildings.push(storage);

    const staging = new Inventory(2);
    const dwarf = makeDwarf(4, 4);
    const site = new TinyHouse(new Vector3(8, 8, 0));
    const goal = new DeliverGoodsGoal(dwarf, ItemIds.Bamboo, 6, staging, site);

    // Act — activate, then walk-integrate the returned velocity (the
    // Dwarf.Tick contract) until the leg completes; leaves act on the
    // position truth, not timers.
    goal.Run(0.1);
    let guard = 0;
    while (!goal.completed && guard < 2000) {
      const velocity = goal.Run(0.1);
      dwarf.position.x += velocity.x;
      dwarf.position.y += velocity.y;
      guard++;
    }

    // Assert — goods moved storage → staging; the dwarf is empty-handed.
    expect(goal.completed).toBe(true);
    expect(staging.GetSlots()[0]).toEqual({ itemType: ItemIds.Bamboo, count: 6 });
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(0);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('DGG-03: a short storage yields a shorter carry — the leg completes with what existed', () => {
    // Arrange — storage holds 2 of the requested 6; dwarf starts on the cell.
    const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Stone, 2);
    EntityService.Instance.buildings.push(storage);

    const staging = new Inventory(2);
    const dwarf = makeDwarf(4, 4);
    const site = new TinyHouse(new Vector3(8, 8, 0));
    const goal = new DeliverGoodsGoal(dwarf, ItemIds.Stone, 6, staging, site);

    // Act
    goal.Run(0.1);
    let guard = 0;
    while (!goal.completed && guard < 2000) {
      const velocity = goal.Run(0.1);
      dwarf.position.x += velocity.x;
      dwarf.position.y += velocity.y;
      guard++;
    }

    // Assert — conservation: 2 moved, nothing created.
    expect(goal.completed).toBe(true);
    expect(staging.GetSlots()[0]).toEqual({ itemType: ItemIds.Stone, count: 2 });
    expect(dwarf.carriedCount).toBe(0);
  });
});
