import { Vector3 } from 'three';
import { GoodsPrepJob, GOODS_PREP_DWARFS_LIMIT } from '_jobs/index';
import { BuildingConstructionJob } from '_jobs/index';
import { GoodsDeliveryTask } from '_tasks/index';
import { ItemIds } from '_utilities/Enums';
import { InventoryService } from '_services/index';
import { TinyHouse } from '_houses/index';
import { Inventory } from '_buildings/inventory/Inventory';

// CAV-023 test design suite GPJ: the per-site prep job (architecture D4) —
// one GoodsDeliveryTask per carry-leg, parallel-capable dwarfsLimit, the
// self-healing shortfall regeneration, and truthful IsCompleted (drained but
// short → NOT completed; staged → completed). Real InventoryService; the
// build job is a real BuildingConstructionJob over a real TinyHouse.

function makeBuildJob(): BuildingConstructionJob {
  const house = new TinyHouse(new Vector3(8, 8, 0));
  return new BuildingConstructionJob(house);
}

describe('GoodsPrepJob (CAV-023 GPJ)', () => {
  beforeEach(() => {
    InventoryService.Setup();
  });

  it('GPJ-01: builds one delivery task per carry-leg (TinyHouse: 20 Bamboo + 4 Stone → 5 legs)', () => {
    // Arrange + Act
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);

    // Assert — ceil(20/6) = 4 Bamboo legs (CAV-041) + ceil(4/6) = 1 Stone leg.
        expect(prepJob.tasks.Size()).toBe(5);
    expect(prepJob.requirements).toEqual([
      { itemType: ItemIds.Bamboo, count: 20 },
      { itemType: ItemIds.Stone, count: 4 },
    ]);
    expect(prepJob.staging).toBe(buildJob.staging);
    expect(prepJob.staging.slotCount).toBe(2);
  });

  it('GPJ-02: Work hands out a DeliverGoodsGoal bound to the shared staging and site', () => {
    // Arrange
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;

    // Act
    const goal = prepJob.Work(dwarf) as any;

    // Assert — the LIFO stack hands out the LAST-built leg (Stone 4); every
    // leg is bound to the build job's staging and the build job's site.
    expect(goal).toBeDefined();
    expect(goal.item).toBe(ItemIds.Stone);
    expect(goal.qty).toBe(4);
    expect(goal.inventory).toBe(buildJob.staging);
        expect(goal.site).toBe(buildJob.building);
    expect(prepJob.tasks.Size()).toBe(4); // 5 legs built (CAV-041), 1 handed out
  });

  it('GPJ-03: IsCompleted stays false while staging is short — even with the leg stack drained', () => {
    // Arrange
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;

    // Act — drain the whole stack by working it (goals handed out but never
    // completed — the goods never arrive).
    while (prepJob.tasks.Size() > 0) {
      prepJob.Work(dwarf);
    }

    // Assert — drained but short: the job stays open (AC-7; JobService.Find
    // never removes it, dwarfs keep getting legs).
    expect(prepJob.IsCompleted()).toBe(false);
  });

  it('GPJ-04: completes exactly when the goods are staged (truthful completion)', () => {
    // Arrange
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);

    // Act — simulate the delivered goods by writing the staging directly
    // (the delivery machinery is DGG/WGG/DPO's verified concern).
        buildJob.staging.Add(ItemIds.Bamboo, 20);
    buildJob.staging.Add(ItemIds.Stone, 4);

    // Assert — with the leg stack drained and goods in place the job is
    // truthfully complete.
    while (prepJob.tasks.Size() > 0) {
      prepJob.Work({ position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any);
    }
    expect(buildJob.AreGoodsStaged()).toBe(true);
    expect(prepJob.IsCompleted()).toBe(true);
  });

  it('GPJ-05: Work regenerates shortfall legs after partial deliveries (self-healing)', () => {
    // Arrange — 20 Bamboo + 4 Stone required; only part of the Bamboo lands.
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    while (prepJob.tasks.Size() > 0) {
      prepJob.Work(dwarf);
    }
    buildJob.staging.Add(ItemIds.Bamboo, 17); // 3 Bamboo + 4 Stone still missing

    // Act — the next Work call on the drained-but-short job rebuilds legs.
    prepJob.Work(dwarf);

    // Assert — shortfall legs: ceil(3/6) + ceil(4/6) = 2 legs (one was just
    // handed out by this Work call).
    expect(prepJob.tasks.Size()).toBe(1);
    expect(prepJob.IsCompleted()).toBe(false);
  });

  it('GPJ-05b: the regenerated shortfall is exactly requirements minus staged (conservation)', () => {
    // Arrange — the full stack drained, everything EXCEPT the last Stone
    // leg already staged (shortfall = 4 Stone).
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    while (prepJob.tasks.Size() > 0) {
      prepJob.Work(dwarf);
    }
        buildJob.staging.Add(ItemIds.Bamboo, 20);
    buildJob.staging.Add(ItemIds.Stone, 0);

    // Act — the next Work regenerates from the shortfall.
    prepJob.Work(dwarf);

    // Assert — 4 Stone = 1 leg; it was handed out, none left queued.
    expect(prepJob.tasks.Size()).toBe(0);
    expect(prepJob.IsCompleted()).toBe(false);
    expect(buildJob.AreGoodsStaged()).toBe(false);
  });

  it('GPJ-06: dwarfsLimit allows parallel haulers (tunable constant)', () => {
    // Arrange + Act + Assert
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    expect(prepJob.dwarfsLimit).toBe(GOODS_PREP_DWARFS_LIMIT);
    expect(GOODS_PREP_DWARFS_LIMIT).toBe(2);
    expect(prepJob.position).toEqual(buildJob.position);
    expect(prepJob.name).toBe('TinyHouse');
  });

  it('GPJ-07: a mine site builds exactly one six-Log leg (CAV-029)', () => {
    // Arrange — an isMine job now carries the CAV-029 mine requirement; its
    // prep job builds exactly one six-Log carry-leg (DWARF_CARRY_LIMIT = 6).
    const mine = { name: 'Coalmine', position: new Vector3(4, 4, 0), height: 1, width: 1, isMine: true, inventory: new Inventory(0) } as any;
    const buildJob = new BuildingConstructionJob(mine);
    const prepJob = new GoodsPrepJob(buildJob);

    // Act + Assert — one leg, not complete until the Logs land (the leg
    // must first be handed out — IsCompleted is truthful, not stack-only).
    expect(buildJob.requirements).toEqual([{ itemType: ItemIds.Log, count: 6 }]);
    expect(prepJob.tasks.Size()).toBe(1);
    expect(prepJob.IsCompleted()).toBe(false);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    prepJob.Work(dwarf);
    expect(prepJob.tasks.Size()).toBe(0);
    expect(prepJob.IsCompleted()).toBe(false);
    buildJob.staging.Add(ItemIds.Log, 6);
    expect(prepJob.IsCompleted()).toBe(true);
  });

  it('GPJ-07b: a zero-requirement site builds no legs and is trivially complete', () => {
    // Arrange — an unconfigured name resolves to zero requirements; its prep
    // job (had one been registered) would be empty and immediately
    // truthful-complete (the fail-safe pin, pre-story behavior).
    const unconfigured = { name: 'NotABuilding', position: new Vector3(4, 4, 0), height: 1, width: 1, isMine: true, inventory: new Inventory(0) } as any;
    const buildJob = new BuildingConstructionJob(unconfigured);
    const prepJob = new GoodsPrepJob(buildJob);

    // Act + Assert
    expect(buildJob.requirements).toEqual([]);
    expect(prepJob.tasks.Size()).toBe(0);
    expect(prepJob.IsCompleted()).toBe(true);
  });

  it('GPJ-08: Work on a drained job that only lacks tier goods (line-item shortfall floor)', () => {
    // Arrange — drain everything, stage only the Bamboo; the Stone line is
    // the shortfall (CreateShortfall floors at zero per line item).
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    while (prepJob.tasks.Size() > 0) {
      prepJob.Work(dwarf);
    }
    buildJob.staging.Add(ItemIds.Bamboo, 32); // over-stage: 12 more than needed

    // Act — the first regeneration Work builds 1 Stone leg and hands it out;
    // the second regenerates the SAME shortfall again (the leg is out with a
    // dwarf and staging is still short) — the open-cycle regeneration, not a
    // one-shot. Nothing is duplicated: the leg target is the shortfall, and
    // the staged counts only change when goods actually land.
    const firstGoal = prepJob.Work(dwarf) as any;
    const secondGoal = prepJob.Work(dwarf) as any;

    // Assert — both handouts are the Stone shortfall leg (qty 4, no Bamboo
    // leg despite the over-stage — the floor at zero held); the job stays
    // open while the goods are not staged.
    expect(firstGoal.item).toBe(1 /* ItemIds.Stone */);
    expect(firstGoal.qty).toBe(4);
    expect(secondGoal.item).toBe(1 /* ItemIds.Stone */);
    expect(secondGoal.qty).toBe(4);
    expect(prepJob.IsCompleted()).toBe(false);
  });
});
