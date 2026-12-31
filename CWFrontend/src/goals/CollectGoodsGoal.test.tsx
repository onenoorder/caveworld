import { Vector3 } from 'three';
import { EntityService, MapService, InventoryService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { SmallStorageHouse } from '_buildings/index';
import { CollectGoodsGoal } from './CollectGoodsGoal';

// CAV-023 test design suite CGG: the stair builder's fetch trip — walk to
// the nearest storage holding stock, withdraw up to the carry window, walk
// back to the stair start. Wait-poll when nothing holds stock (AC-7); a
// short stock yields a shorter carry (Withdraw clamps).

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

describe('CollectGoodsGoal (CAV-023 CGG)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
  });

  it('CGG-01: with no stock anywhere, the trip waits — no mutation, no completion', () => {
    // Arrange
    const emptyStorage = new SmallStorageHouse(new Vector3(4, 4, 0));
    emptyStorage.state = 4;
    EntityService.Instance.buildings.push(emptyStorage);

    const dwarf = makeDwarf(0, 0);
    const goal = new CollectGoodsGoal(dwarf, ItemIds.Bamboo, 6, new Vector3(10, 10, 0));

    // Act — wait-poll ticks.
    const first = goal.Run(0.1);
    const second = goal.Run(0.1);

    // Assert
    expect(goal.completed).toBe(false);
    expect(goal.legsPushed).toBe(false);
    expect(dwarf.carriedCount).toBe(0);
    expect(first.x).toBe(0);
    expect(second.x).toBe(0);
  });

  it('CGG-02: fetches up to the carry window and returns to the stair start', () => {
    // Arrange — a storage with plenty of stock; the stair start sits one cell
    // right of the storage's door cell (door +1 to (5,4)), so both real walk
    // legs (to the door, back to the start) travel +x — the direction the
    // CAV-023 mock-dwarf double integrates (SeekBehavior's component-wise
    // .min drifts +x; real Dwarf.Tick transforms by facing, covered by e2e).
    const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Bamboo, 20);
    EntityService.Instance.buildings.push(storage);

    const dwarf = makeDwarf(4, 4);
    const goal = new CollectGoodsGoal(dwarf, ItemIds.Bamboo, 6, new Vector3(6, 4, 0));

    // Act — activate, then integrate the returned velocity (Dwarf.Tick's
    // contract) until the trip completes.
    goal.Run(0.1);
    let guard = 0;
    while (!goal.completed && guard < 2000) {
      const velocity = goal.Run(0.1);
      dwarf.position.x += velocity.x;
      dwarf.position.y += velocity.y;
      guard++;
    }

    // Assert — the builder carries the fetch qty (≤ carry limit); the stock
    // shrank by exactly that; he stands back at the stair start.
    expect(goal.completed).toBe(true);
    expect(dwarf.carriedItem).toBe(ItemIds.Bamboo);
    expect(dwarf.carriedCount).toBe(6);
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(14);
    expect(dwarf.position.x).toBe(6);
    expect(dwarf.position.y).toBe(4);
  });

  it('CGG-03: a short stock yields a shorter carry — multi-trip emerges from the shortage', () => {
    // Arrange — only 2 Bamboo exist; the trip brings exactly those 2.
    const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Bamboo, 2);
    EntityService.Instance.buildings.push(storage);

    const dwarf = makeDwarf(4, 4);
    // CAV-037: stair start on the +x side of the door cell (5,4) — see CGG-02.
    const goal = new CollectGoodsGoal(dwarf, ItemIds.Bamboo, 6, new Vector3(6, 4, 0));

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
    expect(dwarf.carriedCount).toBe(2);
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(0);
  });
});
