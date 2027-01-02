import { Vector3 } from 'three';
import { GoodsPrepJob, GOODS_PREP_DWARFS_LIMIT } from '_jobs/index';
import { BuildingConstructionJob } from '_jobs/index';
import { GoodsDeliveryTask } from '_tasks/index';
import { ItemIds } from '_utilities/Enums';
import { EntityService, MapService, InventoryService } from '_services/index';
import { SmallStorageHouse, TinyHouse } from '_buildings/index';
import { Inventory } from '_buildings/inventory/Inventory';

// CAV-023 test design suite GPJ: the per-site prep job (architecture D4) —
// one GoodsDeliveryTask per carry-leg, parallel-capable dwarfsLimit, the
// self-healing shortfall regeneration, and truthful IsCompleted (drained but
// short → NOT completed; staged → completed). Real InventoryService; the
// build job is a real BuildingConstructionJob over a real TinyHouse.
// CAV-046 extends the suite for demand-driven leg hand-out (shortfall =
// requirement − staged − in-flight): GPJ-09 reproduces the reported
// over-haul (failing before the fix), GPJ-10/05/05b/08 pin the ledger's
// reap-on-goal-completion semantics.

function makeBuildJob(): BuildingConstructionJob {
  const house = new TinyHouse(new Vector3(8, 8, 0));
  return new BuildingConstructionJob(house);
}

// Drains the job's leg stack with one dwarf, capturing every handed-out
// goal. A goal handed to a dwarf is in-flight; tests drive it to the
// production terminal state (goal.completed — set exactly when the
// DeliverGoodsGoal deposit lands) by flipping the flag.
function handOutAllLegs(prepJob: GoodsPrepJob, dwarf: any): any[] {
  const handedOut: any[] = [];
  while (prepJob.tasks.Size() > 0) {
    const goal = prepJob.Work(dwarf);
    if (goal !== null) {
      handedOut.push(goal);
    }
  }
  return handedOut;
}

// A dwarf double with the full movement contract (the DGG suite's shape) —
// required when a handed-out leg is Run-driven through the real
// DeliverGoodsGoal walk/deposit chain.
function makeHaulingDwarf(x: number, y: number) {
  return { position: new Vector3(x, y, 0), carriedItem: null as any, carriedCount: 0, velocity: new Vector3(), speed: new Vector3(1, 1, 1), maxSpeed: new Vector3(1, 1, 1), direction: new Vector3(1, 0, 0), velocityCalculate: new Vector3(), rotation: 0 } as any;
}

// The DGG suite's MapService.paths double — two-node paths with position
// truth, so the walk integration exercises the real leaf goals.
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
    // leg is bound to the build job's staging and the build job's site
    // (CAV-046: the handed-out leg is tracked in-flight until its goal
    // completes, so a parallel Work call can never re-mint it).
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
    // CAV-046: the legs are in flight — their demand is counted — so Work
    // suppresses regeneration entirely and returns null (no duplicate leg).
    expect(prepJob.Work(dwarf)).toBeNull();
  });

  it('GPJ-04: completes exactly when the goods are staged (truthful completion)', () => {
    // Arrange
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;

    // Act — simulate the delivered goods by writing the staging directly
    // (the delivery machinery is DGG/WGG/DPO's verified concern).
        buildJob.staging.Add(ItemIds.Bamboo, 20);
    buildJob.staging.Add(ItemIds.Stone, 4);

    // Assert — with the leg stack drained, the in-flight legs completed and
    // goods in place the job is truthfully complete (CAV-046: the ledger is
    // reaped, the shortfall regen on the drained stack is satisfied by the
    // staging gate, and staging ends exactly at the requirements).
    const handedOut = handOutAllLegs(prepJob, dwarf);
    for (const goal of handedOut) {
      goal.completed = true;
    }
    prepJob.Work(dwarf);
    expect(buildJob.AreGoodsStaged()).toBe(true);
    expect(prepJob.IsCompleted()).toBe(true);
  });

  it('GPJ-05: Work regenerates shortfall legs after partial deliveries (self-healing)', () => {
    // Arrange — 20 Bamboo + 4 Stone required; the full stack is handed out
    // (in flight), then only part of the Bamboo lands.
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    const handedOut = handOutAllLegs(prepJob, dwarf);
    buildJob.staging.Add(ItemIds.Bamboo, 17); // 3 Bamboo + 4 Stone still missing

    // Act — the in-flight legs complete; the next Work call on the
    // drained-but-short job rebuilds legs from the true shortfall.
    for (const goal of handedOut) {
      goal.completed = true;
    }
    prepJob.Work(dwarf);

    // Assert — shortfall legs: ceil(3/6) + ceil(4/6) = 2 legs (one was just
    // handed out by this Work call).
    expect(prepJob.tasks.Size()).toBe(1);
    expect(prepJob.IsCompleted()).toBe(false);
  });

  it('GPJ-05b: the regenerated shortfall is exactly requirements minus staged and in-flight (conservation)', () => {
    // Arrange — the full stack handed out, everything EXCEPT the last Stone
    // leg already staged (true shortfall = 4 Stone).
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    const handedOut = handOutAllLegs(prepJob, dwarf);
        buildJob.staging.Add(ItemIds.Bamboo, 20);
    buildJob.staging.Add(ItemIds.Stone, 0);

    // Act — the in-flight legs complete; the next Work regenerates from the
    // true shortfall.
    for (const goal of handedOut) {
      goal.completed = true;
    }
    prepJob.Work(dwarf);

    // Assert — 4 Stone = 1 leg; it was handed out, none left queued, and no
    // duplicate ever fires (CAV-046: the handed-out leg covers its demand).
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
    const handedOut = handOutAllLegs(prepJob, dwarf);
    buildJob.staging.Add(ItemIds.Bamboo, 32); // over-stage: 12 more than needed

    // Act — the in-flight legs complete; the first regeneration Work builds
    // and hands out the single Stone shortfall leg.
    for (const goal of handedOut) {
      goal.completed = true;
    }
    const firstGoal = prepJob.Work(dwarf) as any;
    const secondGoal = prepJob.Work(dwarf);

    // Assert — the first handout is the Stone shortfall leg (qty 4, no
    // Bamboo leg despite the over-stage — the floor at zero held). The
    // second Work call returns null (CAV-046: the handed-out leg's 4 Stone
    // are in flight, so the true shortfall is 0 — the pre-fix job re-minted
    // the same leg here, double-hauling the shortfall). The job stays open
    // while the goods are not staged.
    expect(firstGoal.item).toBe(1 /* ItemIds.Stone */);
    expect(firstGoal.qty).toBe(4);
    expect(secondGoal).toBeNull();
    expect(prepJob.IsCompleted()).toBe(false);
  });

  it('GPJ-09 (CAV-046 repro): one-leg requirement + two dwarfs hands out exactly one leg — the second Work returns null while it is in flight', () => {
    // Arrange — the user-reported over-haul: a mine site (one 6-Log leg at
    // DWARF_CARRY_LIMIT 6) with both prep slots filled (GOODS_PREP_DWARFS_LIMIT
    // = 2). Two dwarfs hit the job's Work independently, the LIFO life-goal
    // cycle's parallel Work-call race.
    const mine = { name: 'Coalmine', position: new Vector3(4, 4, 0), height: 1, width: 1, isMine: true, inventory: new Inventory(0) } as any;
    const buildJob = new BuildingConstructionJob(mine);
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarfA = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    const dwarfB = { position: new Vector3(1, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    prepJob.AddDwarf(dwarfA);
    prepJob.AddDwarf(dwarfB);

    // Act — dwarf A pops the only leg (its DeliverGoodsGoal now rides A's
    // stack; the 6 Logs are in flight); dwarf B hits the drained job next.
    const firstGoal = prepJob.Work(dwarfA) as any;
    const secondGoal = prepJob.Work(dwarfB);

    // Assert — exactly one leg was ever handed out: B's Work returned null
    // (the BuildingConstructionJob.Work null precedent) instead of re-minting
    // the same 6-Log leg. Staging is untouched — it can only grow when goods
    // physically land, so it can never exceed the requirement count.
    expect(firstGoal).toBeDefined();
    expect(firstGoal.item).toBe(ItemIds.Log);
    expect(firstGoal.qty).toBe(6);
    expect(secondGoal).toBeNull();
    expect(prepJob.tasks.Size()).toBe(0);
    expect(buildJob.staging.GetSlots().filter(slot => slot.itemType === ItemIds.Log).reduce((total, slot) => total + slot.count, 0)).toBe(0);
  });

  it('GPJ-10 (CAV-046 regression): an in-flight leg frees its demand only when it completes — shortfall re-fires exactly once per true shortfall', () => {
    // Arrange — hand out the whole TinyHouse stack with one dwarf, capturing
    // the five in-flight legs; staging still empty.
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    const handedOut = handOutAllLegs(prepJob, dwarf);
    expect(handedOut.length).toBe(5);
    expect(prepJob.tasks.Size()).toBe(0);

    // Act + Assert 1 — the goods never landed: Work returns null, demand is
    // covered by the five in-flight legs (no regeneration at all).
    expect(prepJob.Work(dwarf)).toBeNull();
    expect(prepJob.tasks.Size()).toBe(0);

    // Act + Assert 2 — all in-flight legs complete (goal.completed flips
    // when the deposit lands — Dwarf.Run drives each leg to this state),
    // freeing their demand for re-accounting.
    for (const goal of handedOut) {
      goal.completed = true;
    }

    // Act + Assert 3 — the shortfall legs re-fire for exactly what is still
    // missing: staging holds nothing, so all 5 legs regenerate (one was
    // handed out by this Work call), sized to the true shortfall.
    prepJob.Work(dwarf);
    expect(prepJob.tasks.Size()).toBe(4);
    expect(prepJob.IsCompleted()).toBe(false);

    // Act + Assert 4 — the goods physically land and the regenerated stack
    // drains: the job truthfully completes (CAV-023 behavior unchanged).
    buildJob.staging.Add(ItemIds.Bamboo, 20);
    buildJob.staging.Add(ItemIds.Stone, 4);
    while (prepJob.tasks.Size() > 0) {
      prepJob.Work(dwarf);
    }
    expect(buildJob.AreGoodsStaged()).toBe(true);
    expect(prepJob.IsCompleted()).toBe(true);
  });

  it('GPJ-11 (CAV-046 regression): parallel dispatch preserved — two dwarfs receive legs when genuine legs remain', () => {
    // Arrange — TinyHouse: 5 genuine legs of demand; both prep slots
    // filled (GOODS_PREP_DWARFS_LIMIT = 2).
    const buildJob = makeBuildJob();
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarfA = { position: new Vector3(0, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    const dwarfB = { position: new Vector3(1, 0, 0), carriedItem: null, carriedCount: 0 } as any;
    prepJob.AddDwarf(dwarfA);
    prepJob.AddDwarf(dwarfB);

    // Act — each dwarf's independent WhatsNext Work cycle pops its own leg.
    const goalA = prepJob.Work(dwarfA) as any;
    const goalB = prepJob.Work(dwarfB) as any;

    // Assert — dispatch up to the dwarf limit is intact: both dwarfs hold a
    // leg (A the LIFO-first Stone leg, B the Bamboo remainder leg), three
    // genuine Bamboo legs remain queued, and the job is truthfully open.
    expect(goalA.item).toBe(ItemIds.Stone);
    expect(goalA.qty).toBe(4);
    expect(goalB.item).toBe(ItemIds.Bamboo);
    expect(goalB.qty).toBe(2);
    expect(prepJob.tasks.Size()).toBe(3);
    expect(prepJob.IsCompleted()).toBe(false);
  });

  it('GPJ-12 (CAV-046 regression): wait-poll preserved — no stock mints no legs, stock appearing flows the SAME leg to completion', () => {
    // Arrange — the full service harness (the DGG-02 shape): services up,
    // path double in place, NO storage holds Logs yet; a mine site's single
    // six-Log leg handed out to dwarf A.
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
    // A real building coerced to the mine's name: the site double must
    // answer GetDoorPosition (the DGG Activate door-cell read) while the
    // name drives the six-Log mine requirement.
    const mine = new TinyHouse(new Vector3(4, 4, 0)) as any;
    mine.name = 'Coalmine';
    mine.isMine = true;
    mine.inventory = new Inventory(0);
    const buildJob = new BuildingConstructionJob(mine);
    const prepJob = new GoodsPrepJob(buildJob);
    const dwarf = makeHaulingDwarf(4, 4);
    prepJob.AddDwarf(dwarf);

    // Act 1 — the leg is handed out and Run-polled while no storage holds
    // stock (the D5 wait semantics: re-scan, no mutation, no completion).
    const leg = prepJob.Work(dwarf) as any;
    leg.Run(0.016);
    leg.Run(0.016);

    // Assert 1 — the leg waits untouched AND the job mints nothing: dwarf
    // B's Work call sees the demand in flight and returns null instead of
    // re-minting the waiting leg.
    expect(leg.completed).toBe(false);
    expect(leg.legsPushed).toBe(false);
    expect(dwarf.carriedCount).toBe(0);
    expect(prepJob.Work({ position: new Vector3(9, 9, 0), carriedItem: null, carriedCount: 0 } as any)).toBeNull();
    expect(prepJob.tasks.Size()).toBe(0);

    // Act 2 — stock appears: a built storage now holds the 6 Logs.
    const storage = new SmallStorageHouse(new Vector3(4, 4, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Log, 6);
    EntityService.Instance.buildings.push(storage);

    // Act 3 — the SAME waiting leg re-activates on the poll and flows to
    // completion (walk-integrated, the DGG-02 drive loop).
    let guard = 0;
    while (!leg.completed && guard < 2000) {
      const velocity = leg.Run(0.1);
      dwarf.position.x += velocity.x;
      dwarf.position.y += velocity.y;
      guard++;
    }

    // Assert — the leg completed through the real chain (withdraw → walk →
    // deposit), the goods landed in staging, the dwarf is empty-handed, and
    // the ledger reap flipped the site's staging gate: the prep job is
    // truthfully complete and the build job becomes dispatchable (AC-4's
    // last-deposit flip).
    expect(leg.completed).toBe(true);
    expect(buildJob.staging.GetSlots()[0]).toEqual({ itemType: ItemIds.Log, count: 6 });
    expect(InventoryService.Instance.Count(storage, ItemIds.Log)).toBe(0);
    expect(dwarf.carriedCount).toBe(0);
    expect(prepJob.Work(dwarf)).toBeNull();
    expect(prepJob.IsCompleted()).toBe(true);
  });
});
