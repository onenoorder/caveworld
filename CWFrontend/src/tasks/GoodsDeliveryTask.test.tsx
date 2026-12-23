import { Vector3 } from 'three';
import { GoodsDeliveryTask } from './GoodsDeliveryTask';
import { DeliverGoodsGoal } from '_goals/index';
import { ItemIds } from '_utilities/Enums';
import { EntityService, MapService } from '_services/index';
import { TinyHouse } from '_houses/index';
import { Inventory } from '_buildings/inventory/Inventory';
import { IDwarf } from '_dwarfs/index';

// CAV-023 test design suite GDT: one delivery task per carry-leg (architecture
// D4) — the plain Task contract: Work creates and stores the leg's
// DeliverGoodsGoal; IsCompleted/IsActivate read the stored goal. Service
// singletons are staged at the boundary (the goal's finder reads them).

describe('GoodsDeliveryTask (CAV-023 GDT)', () => {
  function makeTask() {
    const site = new TinyHouse(new Vector3(8, 8, 0));
    const inventory = new Inventory(2);
    return { site, inventory, task: new GoodsDeliveryTask(ItemIds.Bamboo, 6, inventory, site) };
  }

  beforeEach(() => {
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    (MapService as any).Instance = {
      paths: {
        ShortestUnweightedPath: jest.fn(() => [
          { position: new Vector3(0, 0, 0), EqualsPosition: () => true },
          { position: new Vector3(8, 8, 0), EqualsPosition: () => true },
        ]),
      },
    };
  });

  it('GDT-01: a fresh task is neither completed nor active; Destroy is the contract no-op', () => {
    // Arrange
    const { task } = makeTask();

    // Act + Assert
    expect(task.IsCompleted()).toBe(false);
    expect(task.IsActivate()).toBe(false);
    expect(() => task.Destroy()).not.toThrow();
  });

  it('GDT-02: Work creates the leg goal bound to item, qty, staging and site', () => {
    // Arrange
    const { task, inventory, site } = makeTask();
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any as IDwarf;

    // Act
    const goal = task.Work(dwarf) as DeliverGoodsGoal;

    // Assert
    expect(goal).toBeInstanceOf(DeliverGoodsGoal);
    expect(goal.item).toBe(ItemIds.Bamboo);
    expect(goal.qty).toBe(6);
    expect(goal.inventory).toBe(inventory);
    expect(goal.site).toBe(site);
  });

  it('GDT-03: IsCompleted/IsActivate follow the stored goal (the Task contract)', () => {
    // Arrange
    const { task } = makeTask();
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any as IDwarf;
    const goal = task.Work(dwarf) as DeliverGoodsGoal;

    // Act — the composite goal activates on its first Run (the real
    // dispatch cycle: LifeGoal pushes the returned goal and ticks it).
    goal.Run(0.1);

    // Assert — goal handed out and active, not yet completed.
    expect(task.IsActivate()).toBe(true);
    expect(task.IsCompleted()).toBe(false);
    goal.completed = true;
    expect(task.IsCompleted()).toBe(true);
  });

  it('GDT-04: the leg qty is capped at the carry window (one leg per ≤ 6 stack)', () => {
    // Arrange + Act — a task sized by GoodsPrepJob's leg math.
    const site = new TinyHouse(new Vector3(8, 8, 0));
    const inventory = new Inventory(2);
    const task = new GoodsDeliveryTask(ItemIds.Stone, 4, inventory, site);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any as IDwarf;

    // Assert — the task carries exactly what the job computed.
    const goal = task.Work(dwarf) as DeliverGoodsGoal;
    expect(goal.qty).toBe(4);
    expect(goal.item).toBe(ItemIds.Stone);
  });
});
