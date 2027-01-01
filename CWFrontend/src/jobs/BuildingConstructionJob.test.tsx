import { Vector3 } from 'three';
import { BuildingConstructionJob } from '_jobs/index';
import { ConstructBuildingTask, ConstructScaffoldTask, DeconstructScaffoldTask } from '_tasks/index';
import { ConstructScaffoldingGoal, ConstructBuildingGoal } from '_goals/index';
import { InventoryService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { TinyHouse, SmallHouse } from '_houses/index';
import { CoalMine } from '_buildings/mines/index';
import { Inventory } from '_buildings/inventory/Inventory';
import { IDwarf } from '_dwarfs/index';

// CAV-023 test design suite BCJ: the start-gated house construction job
// (architecture D2/D6/D8) — full-file suite (first-time coverage for this
// file): ctor task layout (pre-existing behavior), job-owned staging
// requirements, the IsFull-primary gate (invisible while unstaged), the
// defense-in-depth Work null, one-shot scaffold consumption at the phase
// transition, and ConstructBuildingGoal never running while goods are
// missing (AC-2: buildProgress does not advance).
//
// CAV-036 pins: the rule "scaffold can only begin when all the Scaffold
// goods are hauled to the building". BCJ-17 isolates the w*h scaffolding
// Bamboo from the tier materials (a complete tier never starts scaffolding
// on its own), BCJ-18 pins the gate opening exactly at the merged-line
// boundary with the scaffolding phase as the first handed-out goal.

function makeDwarf(): IDwarf {
  const dwarf = {
    position: new Vector3(0, 0, 0),
    carriedItem: null,
    carriedCount: 0,
    velocity: new Vector3(),
    speed: new Vector3(1, 1, 1),
    maxSpeed: new Vector3(1, 1, 1),
    direction: new Vector3(1, 0, 0),
    velocityCalculate: new Vector3(),
  } as any;
  return dwarf as IDwarf;
}

describe('BuildingConstructionJob (CAV-023 BCJ)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    // ConstructScaffoldingGoal.Activate builds its walk legs from MapService.
    (global as any).require = global.require;
    const { MapService } = require('_services/index');
    (MapService as any).Instance = {
      paths: {
        ShortestUnweightedPath: jest.fn(() => [
          { position: new Vector3(0, 0, 0), EqualsPosition: () => true },
          { position: new Vector3(8, 8, 0), EqualsPosition: () => true },
        ]),
      },
    };
  });

  describe('ctor task layout (pre-existing behavior, now gated)', () => {
    it('BCJ-01: pushes deconstruct (bottom), h*w+1 construct tasks, scaffold (top)', () => {
      // Arrange — TinyHouse 2×2 → 5 construct tasks.
      const house = new TinyHouse(new Vector3(8, 8, 0));

      // Act
      const job = new BuildingConstructionJob(house);

      // Assert — LIFO order: scaffold task pops first.
      expect(job.tasks.Size()).toBe(7);
      expect(job.tasks.Pop()).toBeInstanceOf(ConstructScaffoldTask);
      for (let i = 0; i < 5; i++) {
        expect(job.tasks.Pop()).toBeInstanceOf(ConstructBuildingTask);
      }
      expect(job.tasks.Pop()).toBeInstanceOf(DeconstructScaffoldTask);
    });

    it('BCJ-02: isMine jobs skip the scaffold tasks entirely', () => {
      // Arrange
      const mine = new CoalMine(new Vector3(4, 4, 0));

      // Act
      const job = new BuildingConstructionJob(mine);

      // Assert
      expect(job.isMine).toBe(true);
      expect(job.tasks.Size()).toBe(2); // h*w+1 = 2 construct tasks, no scaffold
      expect(job.tasks.Pop()).toBeInstanceOf(ConstructBuildingTask);
      expect(job.tasks.Pop()).toBeInstanceOf(ConstructBuildingTask);
    });

    it('BCJ-03: dwarfsLimit follows the (h*w)/2 precedent', () => {
      // Arrange + Act
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));

      // Assert
      expect(job.dwarfsLimit).toBe(2);
    });
  });

  describe('requirements and staging (architecture D2)', () => {
    it('BCJ-04: a house job computes its requirements and an exact-capacity staging', () => {
      // Arrange + Act
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));

      // Assert — TinyHouse: w×h = 4 scaffolding + 4 tier Bamboo → 8; Stone 4.
      expect(job.requirements).toEqual([
        { itemType: ItemIds.Bamboo, count: 8 },
        { itemType: ItemIds.Stone, count: 4 },
      ]);
      expect(job.staging.slotCount).toBe(2);
      expect(job.AreGoodsStaged()).toBe(false);
    });

    it('BCJ-05: a mine job carries six Logs and one staging slot (CAV-029)', () => {
      // Arrange + Act
      const job = new BuildingConstructionJob(new CoalMine(new Vector3(4, 4, 0)));

      // Assert — the mine requirement (six logs, no scaffolding Bamboo line);
      // the gate is closed until the goods are staged.
      expect(job.requirements).toEqual([{ itemType: ItemIds.Log, count: 6 }]);
      expect(job.staging.slotCount).toBe(1);
      expect(job.AreGoodsStaged()).toBe(false);
    });

    it('BCJ-05b: a mine job becomes staged once six Logs land', () => {
      // Arrange + Act
      const job = new BuildingConstructionJob(new CoalMine(new Vector3(4, 4, 0)));
      job.staging.Add(ItemIds.Log, 6);

      // Assert — vacuously-true no more: the goods gate opens on delivery.
      expect(job.AreGoodsStaged()).toBe(true);
      expect(job.IsFull()).toBe(false);
    });
  });

  describe('the start gate (architecture D6, AC-2)', () => {
    it('BCJ-06: IsFull returns true while goods are missing — invisible to dispatch', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));

      // Act + Assert — even with no dwarfs assigned, the job is "full".
      expect(job.AreGoodsStaged()).toBe(false);
      expect(job.IsFull()).toBe(true);
    });

    it('BCJ-07: the gate opens when the goods land in staging', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      expect(job.IsFull()).toBe(true);

      // Act — the prep dwarfs deliver (simulated at the verified seam).
      job.staging.Add(ItemIds.Bamboo, 8);
      job.staging.Add(ItemIds.Stone, 4);

      // Assert — dispatchable again; dwarfsLimit decides the rest.
      expect(job.AreGoodsStaged()).toBe(true);
      expect(job.IsFull()).toBe(false);
    });

    it('BCJ-08: partial staging keeps the gate closed (no partial construction)', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));

      // Act — all the Bamboo, none of the Stone.
      job.staging.Add(ItemIds.Bamboo, 8);

      // Assert
      expect(job.AreGoodsStaged()).toBe(false);
      expect(job.IsFull()).toBe(true);
    });

    it('BCJ-09: Work returns null while goods are missing (defense-in-depth)', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      const dwarf = makeDwarf();

      // Act + Assert — no goal, no task popped, no construction started.
      expect(job.Work(dwarf)).toBeNull();
      expect(job.tasks.Size()).toBe(7);
    });

    it('BCJ-10: the gated build job hands out the scaffold goal once goods land', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      job.staging.Add(ItemIds.Bamboo, 8);
      job.staging.Add(ItemIds.Stone, 4);
      const dwarf = makeDwarf();

      // Act — pre-story behavior resumes: the scaffold phase runs first.
      const goal = job.Work(dwarf);

      // Assert
      expect(goal).toBeInstanceOf(ConstructScaffoldingGoal);
    });

    it('BCJ-10b: a builder holding the gated job waits on null goals until staged (deferral)', () => {
      // Arrange — a dwarf was dispatched BEFORE placement added requirements
      // (the AddDwarf-through-a-future-path guard D6 documents); the goods
      // land afterwards.
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      const dwarf = makeDwarf();
      job.AddDwarf(dwarf);

      // Act — every Work while unstaged hands out nothing and pops nothing;
      // the goods land afterwards and the job releases.
      const held = job.Work(dwarf);
      const heldAgain = job.Work(dwarf);
      const beforeRelease = job.tasks.Size();
      job.staging.Add(ItemIds.Bamboo, 8);
      job.staging.Add(ItemIds.Stone, 4);
      const released = job.Work(dwarf);

      // Assert — wait: null twice with the task stack intact, then the
      // scaffold phase begins (one task popped by the release).
      expect(held).toBeNull();
      expect(heldAgain).toBeNull();
      expect(beforeRelease).toBe(7);
      expect(job.tasks.Size()).toBe(6);
      expect(released).toBeInstanceOf(ConstructScaffoldingGoal);
    });

    it('BCJ-10c: a dispatched dwarf with staged goods whose scaffold task is active yields null (IsFull branch)', () => {
      // Arrange — staged goods, scaffold goal handed out and ACTIVE (the
      // builder is mid-placement): further Work calls on the held job must
      // wait through the phase gate.
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      job.staging.Add(ItemIds.Bamboo, 8);
      job.staging.Add(ItemIds.Stone, 4);
      const dwarf = makeDwarf();
      const scaffoldGoal = job.Work(dwarf) as any;
      scaffoldGoal.Run(0.016); // Activate
      expect(job.constructScaffoldTask?.IsActivate()).toBe(true);

      // Act + Assert — the branch returns null while the phase runs.
      expect(job.Work(dwarf)).toBeNull();
    });

    it('BCJ-10d: consumed scaffold goods do not block Small House construction dispatch', () => {
      const job = new BuildingConstructionJob(new SmallHouse(new Vector3(8, 8, 0)));
      job.staging.Add(ItemIds.Bamboo, 13);
      job.staging.Add(ItemIds.Stone, 4);
      const dwarf = makeDwarf();

      const scaffoldGoal = job.Work(dwarf) as any;
      scaffoldGoal.Run(0.016);
      scaffoldGoal.completed = true;

      expect(job.constructScaffoldTask?.IsActivate()).toBe(false);
      expect(job.constructScaffoldTask?.IsCompleted()).toBe(true);
      expect(job.Work(dwarf)).toBeInstanceOf(ConstructBuildingGoal);
      expect(job.AreGoodsStaged()).toBe(true);
      expect(job.IsFull()).toBe(false);
      expect(job.Work(dwarf)).toBeInstanceOf(ConstructBuildingGoal);
    });
  });

  describe('scaffold goods consumption (architecture D8)', () => {
    it('BCJ-11: consumption is one-shot at the scaffold→construct transition', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      job.staging.Add(ItemIds.Bamboo, 8);
      job.staging.Add(ItemIds.Stone, 4);
      const dwarf = makeDwarf();

      // Act — the real LifeGoal cycle: Work hands out the scaffold goal, the
      // goal activates and completes, the next Work call observes the phase
      // transition and fires the one-shot consumption. Construction tasks
      // remain dispatchable after that transition.
      const scaffoldGoal = job.Work(dwarf) as any;
      expect(scaffoldGoal).toBeInstanceOf(ConstructScaffoldingGoal);
      scaffoldGoal.Run(0.016);        // Activate
      scaffoldGoal.completed = true;  // scaffolding placed
      const constructGoal = job.Work(dwarf) as any;
      const phaseHeldGoal = job.Work(dwarf) as any;

      // Assert — the transition consumed exactly the scaffolding Bamboo (4
      // of the 8); the tier materials stay for construction; the flag is
      // latched: an explicit re-consume attempt moves nothing.
      expect(constructGoal).toBeInstanceOf(ConstructBuildingGoal);
      expect(phaseHeldGoal).toBeInstanceOf(ConstructBuildingGoal);
      const bambooLeft = job.staging.GetSlots().filter(s => s.itemType === ItemIds.Bamboo).reduce((t, s) => t + s.count, 0);
      expect(bambooLeft).toBe(4);
      expect(job.staging.GetSlots().filter(s => s.itemType === ItemIds.Stone).reduce((t, s) => t + s.count, 0)).toBe(4);
      expect(job.scaffoldGoodsConsumed).toBe(true);
      job.ConsumeScaffoldGoods();
      expect(job.staging.GetSlots().filter(s => s.itemType === ItemIds.Bamboo).reduce((t, s) => t + s.count, 0)).toBe(4);
    });

    it('BCJ-12: the mine Work gate returns null until six Logs are staged', () => {
      // Arrange
      const job = new BuildingConstructionJob(new CoalMine(new Vector3(4, 4, 0)));
      const dwarf = makeDwarf();

      // Act + Assert — unstaged: defense-in-depth null, nothing consumed, no
            // task popped (the mine path never touches staging itself).
      expect(job.Work(dwarf)).toBeNull();
      expect(job.scaffoldGoodsConsumed).toBe(false);

      // Staged: the plain construct goals flow (no scaffold phase).
      job.staging.Add(ItemIds.Log, 6);
      expect(job.Work(dwarf)).toBeInstanceOf(ConstructBuildingGoal);
    });

        it('BCJ-12b: the mine path drains fully once staged and consumes nothing (branch + super.Work)', () => {
      // Arrange
      const job = new BuildingConstructionJob(new CoalMine(new Vector3(4, 4, 0)));
      job.staging.Add(ItemIds.Log, 6);
      const dwarf = makeDwarf();

      // Act — hand out both goals; the stack drains.
      const first = job.Work(dwarf);
      const second = job.Work(dwarf);

      // Assert — both handed out, nothing consumed, job completes (the
      // pre-existing mine semantics ride through the goods gate untouched).
      expect(first).toBeInstanceOf(ConstructBuildingGoal);
      expect(second).toBeInstanceOf(ConstructBuildingGoal);
      expect(job.scaffoldGoodsConsumed).toBe(false);
      expect(job.IsCompleted()).toBe(true);
    });

    it('BCJ-12c: consuming on a zero-requirement job is a safe no-op (early return)', () => {
      // Arrange — a non-mine-shaped job whose name resolves to zero
      // requirements (direct D8 call; unreachable through normal placement).
      const unconfigured = { name: 'CoalMine', position: new Vector3(4, 4, 0), height: 1, width: 1, isMine: true, inventory: new Inventory(0) } as any;
      const job = new BuildingConstructionJob(unconfigured);

      // Act + Assert — the find misses, the guard returns; nothing mutated.
      expect(() => job.ConsumeScaffoldGoods()).not.toThrow();
      expect(job.scaffoldGoodsConsumed).toBe(true);
    });

    it('BCJ-12d: Destroy drains the task stack; Tick is the base no-op (the Job contract)', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      expect(job.tasks.Size()).toBe(7);

      // Act — the job-level Tick is a deliberate no-op (goals tick through
      // the dwarf's LifeGoal, not the job); Destroy drains the stack.
      expect(() => job.Tick(0.016)).not.toThrow();
      job.Destroy();

      // Assert
      expect(job.tasks.Size()).toBe(0);
    });
  });

  describe('AC-2 end-to-end: buildProgress never advances without materials', () => {
    it('BCJ-13: the construction goal runs only after goods land (Conservation via real legs)', () => {
      // Arrange — a house and a real storage seeded with the exact goods.
      const house = new TinyHouse(new Vector3(8, 8, 0));
      const job = new BuildingConstructionJob(house);
      const staging = job.staging;
      const dwarf = makeDwarf();

      // Act — goods missing: no goal, no Build calls.
      const gated = job.Work(dwarf);
      expect(gated).toBeNull();
      expect(house.buildProgress).toBe(0);

      // Goods land; the gate opens and construction begins.
      staging.Add(ItemIds.Bamboo, 8);
      staging.Add(ItemIds.Stone, 4);
      const goal = job.Work(dwarf) as ConstructScaffoldingGoal;
      expect(goal).toBeDefined();

      // Assert — the handed-out goal is the scaffolding phase; nothing has
      // built the house yet (buildProgress still 0 — the dwarf must actually
      // run the goal, and even then the scaffold phase precedes Construct).
      expect(house.buildProgress).toBe(0);
      expect(house.state).toBe(0);
    });
  });

  describe('IsCompleted (pre-existing semantics preserved)', () => {
    it('BCJ-14: completes only when the deconstruct phase completed (non-mine)', () => {
      // Arrange
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));

      // Act + Assert — tasks present, phases unrun.
      expect(job.IsCompleted()).toBe(false);
    });

    it('BCJ-15: a staged mine job completes through the base semantics', () => {
      // Arrange — the six Logs land first; the gate opens.
      const job = new BuildingConstructionJob(new CoalMine(new Vector3(4, 4, 0)));
      job.staging.Add(ItemIds.Log, 6);
      const dwarf = makeDwarf();

      // Assert — handing out both tasks drains the stack.
      expect(job.IsCompleted()).toBe(false);
      job.Work(dwarf);
      job.Work(dwarf);
      expect(job.IsCompleted()).toBe(true);
    });

    it('BCJ-16: IsFull across the gate with dwarfs assigned — staged dwarfs follow the phase gates', () => {
      // Arrange — a fully staged house job with a builder already assigned.
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      const dwarf = makeDwarf();
      job.staging.Add(ItemIds.Bamboo, 8);
      job.staging.Add(ItemIds.Stone, 4);
      const scaffoldGoal = job.Work(dwarf) as any;
      scaffoldGoal.Run(0.016);

      // Act + Assert — during the scaffold phase the job is full to Find
      // (the phase gate), regardless of the goods gate.
      job.AddDwarf(dwarf);
      expect(job.IsFull()).toBe(true);

      // And a mine job: IsFull true while unstaged (invisible to Find), the
      // base branch once the six Logs are staged.
      const mine = new BuildingConstructionJob(new CoalMine(new Vector3(4, 4, 0)));
      expect(mine.IsFull()).toBe(true);
      mine.staging.Add(ItemIds.Log, 6);
      expect(mine.IsFull()).toBe(false);
            mine.AddDwarf(dwarf);
      expect(mine.IsFull()).toBe(true);
    });
  });

  describe('CAV-036: scaffold begins only when all Scaffold goods are hauled', () => {
    it('BCJ-17: complete tier goods alone never start scaffolding (w*h Bamboo isolation)', () => {
      // Arrange — the TinyHouse tier materials (Bamboo 4 + Stone 4) staged
      // in full, but the w*h = 4 scaffolding Bamboo still missing: staging
      // holds 4 of the merged Bamboo line's 8.
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      job.staging.Add(ItemIds.Bamboo, 4);
      job.staging.Add(ItemIds.Stone, 4);
      const dwarf = makeDwarf();

      // Act + Assert — the scaffolding phase is unreachable: no goal, no
      // task popped, invisible to dispatch, buildProgress still 0. The
      // tier's own Bamboo does not double as the scaffolding Bamboo.
      expect(job.AreGoodsStaged()).toBe(false);
      expect(job.IsFull()).toBe(true);
      expect(job.Work(dwarf)).toBeNull();
      expect(job.tasks.Size()).toBe(7);
    });

    it('BCJ-18: the gate opens exactly at the merged Bamboo boundary and scaffolding is the first phase', () => {
      // Arrange — Bamboo 7 (one short of 4 scaffolding + 4 tier), Stone full.
      const job = new BuildingConstructionJob(new TinyHouse(new Vector3(8, 8, 0)));
      job.staging.Add(ItemIds.Bamboo, 7);
      job.staging.Add(ItemIds.Stone, 4);
      const dwarf = makeDwarf();

      // Act — one more hauled Bamboo completes the Scaffold goods.
      job.staging.Add(ItemIds.Bamboo, 1);

      // Assert — the very first handed-out goal is the scaffolding phase.
      expect(job.AreGoodsStaged()).toBe(true);
      expect(job.Work(dwarf)).toBeInstanceOf(ConstructScaffoldingGoal);
    });

    it('BCJ-19: partial staging keeps scaffolding unreachable for mines too (six-Log rule)', () => {
      // Arrange — a mine needs exactly six hauled Logs.
      const job = new BuildingConstructionJob(new CoalMine(new Vector3(4, 4, 0)));
      const dwarf = makeDwarf();

      // Act + Assert — five Logs: gated; the sixth opens the plain build.
      job.staging.Add(ItemIds.Log, 5);
      expect(job.Work(dwarf)).toBeNull();
      job.staging.Add(ItemIds.Log, 1);
      expect(job.Work(dwarf)).toBeInstanceOf(ConstructBuildingGoal);
    });
  });
});
