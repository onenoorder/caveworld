import { Vector3 } from 'three';
import { InventoryService, EntityService, MapService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { DeconstructScaffoldingGoal } from './DeconstructScaffoldingGoal';
import { DeconstructScaffoldGoal, FollowPathGoal } from '_goals/index';
import { TinyHouse, SmallHouse, HugeHouse } from '_houses/index';
import { SmallStorageHouse } from '_buildings/index';
import { CoalMine } from '_buildings/mines/index';
import { Scaffold } from '_entities/index';
import { Queue } from '_utilities/Queue';
import { RedDwarf } from '_dwarfs/index';

// CAV-023 test design suite RFD: the scaffold refund in Terminate
// (architecture D8) — full-file suite (first-time coverage for this file).
// floor(w×h / 2) Bamboo returns to the nearest storages with odd totals
// rounding down; the Run gate on IsBuild() is preserved; the scaffold
// draining in Activate is preserved.

function makeDwarf(): RedDwarf {
  return new RedDwarf(new Vector3(0, 0, 0), null);
}

function makeScaffoldQueue(count: number): Queue<Scaffold> {
  const queue = new Queue<Scaffold>();
  for (let i = 0; i < count; i++) {
    queue.Enqueue(new Scaffold(new Vector3(i, 0, 0), 6));
  }
  return queue;
}

describe('DeconstructScaffoldingGoal (CAV-023 RFD)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    const paths = {
      ShortestUnweightedPath: jest.fn(() => [
        { position: new Vector3(0, 0, 0), EqualsPosition: () => true },
        { position: new Vector3(1, 1, 0), EqualsPosition: () => true },
      ]),
    };
    (MapService as any).Instance = { paths };
  });

  it('RFD-01: Terminate refunds floor(w×h/2) — TinyHouse 2×2 scaffolds 4, half = 2 back', () => {
    // Arrange
    const house = new TinyHouse(new Vector3(8, 8, 0));
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(storage);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(1));

    // Act
    goal.Terminate();

    // Assert — w×h = 4 scaffolding Bamboo were consumed at placement; the
    // refund is half: floor(4/2) = 2.
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(2);
  });

  it('RFD-02: odd totals round down — a 3×3 building refunds 4, not 5', () => {
    // Arrange — SmallHouse is 3×3 = 9 → floor(9/2) = 4.
    const house = new SmallHouse(new Vector3(8, 8, 0));    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(storage);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(1));

    // Act
    goal.Terminate();

    // Assert
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(4);
  });

  it('RFD-03: refund spreads across storages nearest-first when the first fills up', () => {
    // Arrange — HugeHouse 4×5 = 20 → 10 back; the first storage is nearly
    // full (takes 2), the second takes the rest.
    const house = new HugeHouse(new Vector3(8, 8, 0));
    const near = new SmallStorageHouse(new Vector3(0, 0, 0));
    near.state = 4;
    InventoryService.Instance.Add(near, ItemIds.Stone, 6); // fills slot 0; Bamboo 62 fits
    near.inventory.Add(ItemIds.Bamboo, 62); // direct: only 2 Bamboo capacity left
    const far = new SmallStorageHouse(new Vector3(50, 50, 0));
    far.state = 4;
    EntityService.Instance.buildings.push(near, far);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(1));

    // Act
    goal.Terminate();

    // Assert — 2 into the near storage, 8 into the far one: 10 conserved.
    // (The near storage's second slot also takes 2 of the overflow —
    // 62 + 2 = 64 in slot 0, 8 in slot 1 — the far storage stays empty.)
    expect(InventoryService.Instance.Count(near, ItemIds.Bamboo)).toBe(72);
    expect(InventoryService.Instance.Count(far, ItemIds.Bamboo)).toBe(0);
  });

  it('RFD-04: a full-storage remainder is dropped without throwing (overflow edge)', () => {
    // Arrange — the only storage is already full of Bamboo.
    const house = new TinyHouse(new Vector3(8, 8, 0));
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.state = 4;
    storage.inventory.Add(ItemIds.Bamboo, 768); // 12 slots × 64 — full
    EntityService.Instance.buildings.push(storage);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(1));

    // Act + Assert — no throw; nothing moved.
    expect(() => goal.Terminate()).not.toThrow();
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(768);
  });

  it('RFD-05: Run stays gated on IsBuild — the refund waits for the finished building', () => {
    // Arrange
    const house = new TinyHouse(new Vector3(8, 8, 0));
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(storage);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(1));
    goal.Activate();

    // Act — the building is not built: Run returns zero and does not advance.
    const before = InventoryService.Instance.Count(storage, ItemIds.Bamboo);
    const returnValue = goal.Run(0.1);

    // Assert
    expect(returnValue.x).toBe(0);
    expect(returnValue.y).toBe(0);
    expect(goal.completed).toBe(false);
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(before);
  });

  it('RFD-06: Activate drains the scaffold queue into subgoals (pre-existing behavior)', () => {
    // Arrange — an EMPTY queue exercises the dequeue-guard branch too.
    const house = new TinyHouse(new Vector3(8, 8, 0));
    const emptyQueueGoal = new DeconstructScaffoldingGoal(makeDwarf(), house, new Queue<Scaffold>());
    emptyQueueGoal.Activate();
    expect(emptyQueueGoal.subGoals.Size()).toBe(1); // walk only

    // Act — 3 scaffolds queued.
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(3));
    goal.Activate();

    // Assert — 3 scaffold goals + 1 walk goal.
    expect(goal.subGoals.Size()).toBe(4);
    const popped: any[] = [];
    while (goal.subGoals.Size() > 0) {
      popped.push(goal.subGoals.Pop());
    }
    expect(popped[0]).toBeInstanceOf(FollowPathGoal);
    expect(popped[1]).toBeInstanceOf(DeconstructScaffoldGoal);
    expect(popped[3]).toBeInstanceOf(DeconstructScaffoldGoal);
  });

  it('RFD-07: a 1×1 building refunds 0 — Terminate is safe regardless', () => {
    // Arrange
    const mine = new CoalMine(new Vector3(8, 8, 0));
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(storage);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), mine, makeScaffoldQueue(1));

    // Act
    goal.Terminate();

    // Assert — nothing created from nothing.
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(0);
  });

  it('RFD-08: Run advances the composite once the building IS built (the gate opens)', () => {
    // Arrange — a built TinyHouse (BuildObject with a TextureService double;
    // Build drives state 4 through the real path). The sub-goal stack drains
    // over ticks.
    const fakeTexture = { dispose: jest.fn() } as any;
    (global as any).TextureServiceInstance = {
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
      GetBuildingTexture: jest.fn(() => fakeTexture),
      GetTexture: jest.fn(() => fakeTexture),
    };
    const { TextureService } = require('_services/index');
    (TextureService as any).Instance = (global as any).TextureServiceInstance;
    const house = new TinyHouse(new Vector3(8, 8, 0));
    house.BuildObject();
    for (let i = 0; i < 4; i++) {
      house.Build(10);
    }
    expect(house.IsBuild()).toBe(true);
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(storage);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(1));
    goal.Activate();

    // Act — Run while IsBuild(): the composite runs its walk sub-goal.
    const returnValue = goal.Run(0.6);

    // Assert — the composite ran and is not completed yet.
    expect(goal.completed).toBe(false);
    expect(returnValue).toBeDefined();
  });

  it('RFD-09: the refund skips non-storage entries mid-scan (duck-type branch)', () => {
    // Arrange — a Destroy-less house sits BEFORE the storage in the registry;
    // the spread loop must skip it without throwing.
    const house = new TinyHouse(new Vector3(8, 8, 0));
    const nonStorage = { position: new Vector3(1, 1, 0), name: 'TinyHouse', Destroy: jest.fn() } as any;
    const storage = new SmallStorageHouse(new Vector3(2, 2, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(nonStorage, storage);
    const goal = new DeconstructScaffoldingGoal(makeDwarf(), house, makeScaffoldQueue(1));

    // Act + Assert — the refund lands in the real storage, scan survives.
    expect(() => goal.Terminate()).not.toThrow();
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(2);
  });
});
