import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services cycle from the
// services side first is the established convention (Woodworks.test).
import { JobService, InventoryService, TextureService } from '_services/index';
import { Mine, DripOneOre, ConsumeOneLog } from './Mine';
import { CoalMine } from './CoalMine';
import { IronMine } from './IronMine';
import { GoldMine } from './GoldMine';
import { CrystalMine } from './CrystalMine';
import { MithrilMine } from './MithrilMine';
import { ItemIds } from '_utilities/Enums';
import {
  SECONDS_PER_INPUT_MINE, SECONDS_PER_OUTPUT_DRIP_MINE, OUTPUT_PER_INPUT_MINE,
  MINE_START_THRESHOLD_LOGS, MINE_LIFETIME_OUTPUT,
  SECONDS_PER_INPUT_MINE_STEEL, SECONDS_PER_OUTPUT_DRIP_MINE_STEEL,
  MINE_START_THRESHOLD_STEEL, MINE_CONSTRUCTION_HOLD_SECONDS,
} from '_buildings/inventory/ProductionRecipes';
import { ProductionJob } from '_jobs/index';
import { IDwarf } from '_dwarfs/index';
import { ConstructBuildingGoal } from '_goals/ConstructBuildingGoal';

// CAV-030 test design suites MK/MN/ML/MW/MT/MP - the single shared test
// surface for the mine production machinery (mines differ only in recipe
// data; the suite parameterizes over the concrete classes):
//   MK: registration gate - state < 6 no-op (explicitly state 4, the
//       factory-gate trap), exactly-one idempotent registration at 6.
//   MN: inert mines - recipe null, Tick no-op, never registered
//       (CAV-039 narrows the inert set to Goldmine alone).
//   ML: threshold latch - engage at 21 / freeze below / run-below-21
//       mid-run / disengage on empty / re-arm at 21.
//   MW: Tick gates + boundaries - drip/log timing, pause/resume, freeze
//       conditions, overshoot carry, one-boundary-at-a-time parity.
//   MT: pure completion steps - success + loud-failure branches (AC-3).
//   MP: Ironmine parity (AC-4) over the iron recipe data.
//   MC/MM: CAV-039 steel-mine parity - Crystalmine/Mithrilmine run the same
//       shared machinery on their own data (Steel -> Crystal/Mithril, 30 s
//       input, 15 s drip, threshold 6).
// Real services throughout; the worker is an IDwarf-shaped position stub
// (the Woodworks.test precedent - the gate reads position only).

function setupTextureDouble() {
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    GetMineConstructionTexture: jest.fn(() => fakeTexture),
    GetMineTexture: jest.fn(() => fakeTexture),
  };
}

// A dwarf-shaped stub parked at (x, y); the Tick gate and the job assign
// logic read only position/carried fields.
function makeDwarf(x: number, y: number): IDwarf {
  return {
    position: new Vector3(x, y, 0),
    carriedItem: null,
    carriedCount: 0,
  } as unknown as IDwarf;
}

// Build a mine through the real Build path: six stages, then the CAV-048
// construction hold releases through the Tick wall clock (the builder banks
// only ~20 s of Build time; the hold's tail lives on Tick), state 6 at the end.
function buildMine<T extends Mine>(mine: T): T {
  mine.BuildObject();
  for (let stage = 0; stage < 6; stage++) {
    mine.Build(mine.buildTotal / 6);
  }
  expect(mine.state).toBe(5);
  mine.SetConstructionDwarf(makeDwarf(0, 0));
  mine.Tick(MINE_CONSTRUCTION_HOLD_SECONDS);
  expect(mine.state).toBe(6);
  return mine;
}

// CAV-048 test design suite MH: the 60 s construction hold between the
// builder's last step (state 5) and completion (state 6).
//   MH-1: hold gates the flip - Build time alone never reaches state 6.
//   MH-2: hold accrues on Tick only while fully staged (no Build progress).
//   MH-3: the hold releases and the production job registers immediately.
//   MH-4: partial hold keeps state 5; the mine stays unregistered and inert.
//   MH-5: a never-built mine never accrues the hold (no wall-clock flip).
describe('Mine construction hold (CAV-048 MH)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MH-1: Build time alone leaves the mine at state 5 - the flip is hold-gated', () => {
    // Arrange - the builder's whole arc: 2 tasks x 10 build steps of 1 s.
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.BuildObject();
    for (let step = 0; step < 20; step++) {
      mine.Build(1);
    }

    // Assert - staged (IsBuild) but resting: no texture swap, no state 6.
    expect(mine.state).toBe(5);
    expect(mine.IsBuild()).toBe(true);
    expect(mine.IsFullyBuilt()).toBe(false);
    expect(TextureService.Instance.GetMineTexture).not.toHaveBeenCalled();
  });

  it('MH-2: the hold accrues on Tick delta while staged and carries overshoot', () => {
    // Arrange - staged at state 5.
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.BuildObject();
    for (let step = 0; step < 20; step++) {
      mine.Build(1);
    }
    mine.SetConstructionDwarf(makeDwarf(0, 0));

    // Act - 30 s of frames, then the crossing 35 s frame.
    mine.Tick(30);
    expect(mine.state).toBe(5);
    expect(mine.constructionHoldElapsed).toBe(30);
    mine.Tick(35);

    // Assert - flipped exactly at the boundary; the overshoot was dropped.
    expect(mine.state).toBe(6);
    expect(mine.constructionHoldElapsed).toBe(0);
    expect(TextureService.Instance.GetMineTexture).toHaveBeenCalledWith('Coalmine');
  });

  it('MH-3: at the boundary the production job registers - the MK gate is state-6, not Build-time', () => {
    // Arrange - staged at state 5.
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.BuildObject();
    for (let step = 0; step < 20; step++) {
      mine.Build(1);
    }
    mine.SetConstructionDwarf(makeDwarf(0, 0));
    expect(JobService.Instance.jobs).toHaveLength(0);

    // Act - the hold completes inside one Tick.
    mine.Tick(MINE_CONSTRUCTION_HOLD_SECONDS);

    // Assert - state 6 AND the registration landed in the same Tick.
    expect(mine.state).toBe(6);
    expect(JobService.Instance.jobs).toHaveLength(1);
    expect(JobService.Instance.jobs[0]).toBeInstanceOf(ProductionJob);
  });

  it('MH-4: a partial hold keeps state 5, unregistered, and accumulators at zero', () => {
    // Arrange - staged at state 5, stock the threshold so a wrongly-open
    // gate would immediately engage the latch.
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.BuildObject();
    for (let step = 0; step < 20; step++) {
      mine.Build(1);
    }
    mine.SetConstructionDwarf(makeDwarf(0, 0));
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act - a long frame well short of the hold.
    mine.Tick(10);

    // Assert - still resting: no job, no production clock, no completion.
    expect(mine.state).toBe(5);
    expect(JobService.Instance.jobs).toHaveLength(0);
    expect(mine.productionEngaged).toBe(false);
    expect(mine.dripElapsed).toBe(0);
    expect(mine.logElapsed).toBe(0);
    expect(mine.constructionHoldElapsed).toBe(10);
  });

  it('MH-5: a never-built mine never accrues the hold - placement alone cannot complete it', () => {
    // Arrange - a fresh mine, never driven through Build.
    const mine = new CoalMine(new Vector3(0, 0, 0));
    expect(mine.state).toBe(0);

    // Act - long wall-clock ticks with no build progress at all.
    mine.Tick(MINE_CONSTRUCTION_HOLD_SECONDS);
    mine.Tick(MINE_CONSTRUCTION_HOLD_SECONDS);

    // Assert - state 0, no hold banked, no job: the IsBuild() guard held.
    expect(mine.state).toBe(0);
    expect(mine.constructionHoldElapsed).toBe(0);
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  it('MH-6: the hold pauses without its construction dwarf inside and resumes on return', () => {
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.BuildObject();
    for (let step = 0; step < 20; step++) {
      mine.Build(1);
    }

    mine.SetConstructionDwarf(makeDwarf(1, 0));
    mine.Tick(30);
    expect(mine.constructionHoldElapsed).toBe(0);

    mine.SetConstructionDwarf(makeDwarf(0, 0));
    mine.Tick(30);
    expect(mine.constructionHoldElapsed).toBe(30);

    mine.SetConstructionDwarf(makeDwarf(1, 0));
    mine.Tick(30);
    expect(mine.constructionHoldElapsed).toBe(30);

    mine.SetConstructionDwarf(makeDwarf(0, 0));
    mine.Tick(30);
    expect(mine.state).toBe(6);
  });

  it('MH-7: the builder goal stays active in the mine until the hold completes', () => {
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.BuildObject();
    for (let step = 0; step < 10; step++) {
      mine.Build(1);
    }

    const dwarf = makeDwarf(0, 0);
    const goal = new ConstructBuildingGoal(dwarf, mine, true);
    goal.active = true;
    goal.completed = true;
    goal.buildProgress = 10;

    goal.Run(0);
    expect(goal.completed).toBe(false);

    mine.Tick(MINE_CONSTRUCTION_HOLD_SECONDS);
    goal.Run(0);
    expect(mine.IsFullyBuilt()).toBe(true);
    expect(goal.completed).toBe(true);
  });
});

// Stock the kind-gated input slot through the real InventoryService (the
// built-state gate passes at state 6; the slot accepts only Log).
function stockLogs(mine: Mine, count: number): void {
  const result = InventoryService.Instance.Add(mine, ItemIds.Log, count);
  expect(result).toEqual({ accepted: count, rejected: 0 });
}

// CAV-039: stock Steel through the real service - the steel mines' input
// kind (the recipe-driven kind gate accepts only Steel in the input slot).
function stockSteel(mine: Mine, count: number): void {
  const result = InventoryService.Instance.Add(mine, ItemIds.Steel, count);
  expect(result).toEqual({ accepted: count, rejected: 0 });
}

// Register the job (one Tick) and assign the worker inside the footprint.
function assignWorkerInside(mine: Mine): ProductionJob {
  mine.Tick(0.016);
  const job = JobService.Instance.jobs[0] as ProductionJob;
  job.AddDwarf(makeDwarf(0, 0));
  return job;
}

describe('Mine production registration (CAV-030 MK)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MK-01: Tick below state 6 registers no job - nothing joins the queue unbuilt', () => {
    // Arrange - a fresh Coalmine (born state 0).
    const mine = new CoalMine(new Vector3(0, 0, 0));
    expect(mine.state).toBe(0);

    // Act
    mine.Tick(1);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  it('MK-02: Tick at state 4 registers no job - the factory completion gate is NOT the mine gate (R3)', () => {
    // Arrange - a Coalmine forced to the FACTORY completion state.
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.state = 4;

    // Act
    mine.Tick(1);

    // Assert - mines complete at state 6; state 4 must stay jobless.
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  it('MK-03: reaching state 6 registers exactly one ProductionJob; Tick is idempotent (AC-7)', () => {
    // Arrange - a Coalmine driven through the real six-stage build.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));

    // Act - many ticks, one registration.
    mine.Tick(0.016);
    mine.Tick(0.016);
    mine.Tick(0.016);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    expect(job).toBeInstanceOf(ProductionJob);
    expect(job.building).toBe(mine);
    expect(job.dwarfsLimit).toBe(1);
    expect(job.IsCompleted()).toBe(false);
        expect(job.recipe).toBe(mine.recipe);
  });

  it('MK-04 (CAV-043): IsFullyBuilt answers the MINE gate — state 4 false mid-construction, state 6 true built', () => {
    // Arrange - a Coalmine forced to the FACTORY completion state (the
    // MK-02 shape) and one driven through the real six-stage build.
    const midConstruction = new CoalMine(new Vector3(0, 0, 0));
    midConstruction.state = 4;
    const built = buildMine(new CoalMine(new Vector3(0, 0, 0)));

    // Act + Assert - the mine override: state 6 is "fully built", the
    // factory's state 4 is NOT (a mine at 4 is ~4/6 through construction).
    expect(midConstruction.state).toBe(4);
    expect(midConstruction.IsFullyBuilt()).toBe(false);
    expect(built.state).toBe(6);
    expect(built.IsFullyBuilt()).toBe(true);
  });
});

describe('Inert mines (CAV-030 MN)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

    it('MN-01: the recipeless mine stays inert through completion - no job, no production state (AC-8)', () => {
    // Arrange - a Goldmine (no recipe entry) driven fully built.
    const mine = buildMine(new GoldMine(new Vector3(0, 0, 0)));

    // Act - long ticks across the "productive" window.
    mine.Tick(1);
    mine.Tick(SECONDS_PER_INPUT_MINE);

        // Assert - null recipe, no job, latch never engages, nothing threw.
    expect(mine.recipe).toBeNull();
    expect(JobService.Instance.jobs).toHaveLength(0);
    expect(mine.productionEngaged).toBe(false);
    expect(mine.dripElapsed).toBe(0);
    expect(mine.logElapsed).toBe(0);
  });

  it('MN-02: the CAV-039 steel mines left the inert set - both carry recipes (AC-1)', () => {
    // Arrange - the two mines MN used to cover as inert.
    const crystal = buildMine(new CrystalMine(new Vector3(0, 0, 0)));
    const mithril = buildMine(new MithrilMine(new Vector3(0, 0, 0)));

    // Act - one tick each: registration fires (MK's gate, recipe present).
    crystal.Tick(0.016);
    mithril.Tick(0.016);

    // Assert - recipes present, both registered (inert-set narrowing is
    // complete: Goldmine alone is left in MN).
    expect(crystal.recipe).not.toBeNull();
    expect(mithril.recipe).not.toBeNull();
    expect(JobService.Instance.jobs).toHaveLength(2);
  });
});

// CAV-034 test design suites (TC-U28 freeze, TC-U31 inert-mine flag): the
// OFF freeze is DELIVERED by D3 composition (no flag conjunct in the Tick —
// the empty roster engages the existing worker-presence gate), and the
// inert mines carry the toggle with zero simulated effect (D6).
describe('Mine operational gate (CAV-034 MOP)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MOP-01 (TC-U28): OFF with the roster emptied - both accumulators frozen with progress kept, no ore added (AC3)', () => {
    // Arrange - a built Coalmine, engaged latch, one Log in, progress
    // banked on both clocks; then OFF.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    mine.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockLogs(mine, 21);
    mine.Tick(0.016); // latch engage tick
    expect(mine.productionEngaged).toBe(true);
    stockLogs(mine, 20); // 41 total - the latch holds (input never empties)
    mine.Tick(3);
    const dripFrozen = mine.dripElapsed;
    const logFrozen = mine.logElapsed;
    expect(dripFrozen).toBeGreaterThan(0);
    expect(logFrozen).toBeGreaterThan(0);

    // Act - OFF; the roster empties exactly as the boundary release
    // empties it (Job.Release splices the finishing dwarf); then long
    // ticks: the empty roster engages the existing worker-presence gate.
    mine.SetOperational(false);
    job.Release(job.dwarfs[0]);
    expect(job.dwarfs).toHaveLength(0);
    mine.Tick(SECONDS_PER_INPUT_MINE);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE * 4);

    // Assert - no ore added, no Log consumed, both accumulators untouched.
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(41);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(0);
    expect(mine.dripElapsed).toBe(dripFrozen);
    expect(mine.logElapsed).toBe(logFrozen);
  });

  it('MOP-02 (TC-U29): freeze → resume continues from the kept clocks - no reset, no duplication (AC4)', () => {
    // Arrange - engaged mine with a worker inside; bank 9 s on both clocks
    // (just under the 10 s drip boundary).
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    mine.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);
    stockLogs(mine, 41);
    mine.Tick(9);
    const dripFrozen = mine.dripElapsed;
    expect(dripFrozen).toBeGreaterThan(8);

    // Act - OFF freeze: the release empties the roster and the clocks
    // keep the banked values through long ticks.
    mine.SetOperational(false);
    job.Release(worker);
    mine.Tick(60);
    expect(mine.dripElapsed).toBe(dripFrozen);

    // Act - ON + the same roster state (the worker re-enters the reopened
    // slot): accumulation resumes from the kept value; 1 s more crosses
    // the drip boundary exactly once.
    mine.SetOperational(true);
    job.AddDwarf(worker);
    mine.Tick(1);

    // Assert - exactly one drip: the banked 9 s still counted (no loss),
    // no double-drip (no duplication).
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(1);
    expect(mine.lifetimeProduced).toBe(1);
  });

  it('MOP-03 (TC-U31): an inert mine carries the flag with zero simulated effect in both states (D6)', () => {
    // Arrange - a fully built Goldmine (recipe null, never registers).
    const mine = buildMine(new GoldMine(new Vector3(0, 0, 0)));
    expect(mine.recipe).toBeNull();

    // Act + Assert - the flag flips and persists; ticks stay no-ops.
    mine.SetOperational(false);
    expect(mine.isOperational).toBe(false);
    expect(() => mine.Tick(1)).not.toThrow();
    expect(mine.dripElapsed).toBe(0);
    expect(mine.logElapsed).toBe(0);
    expect(JobService.Instance.jobs).toHaveLength(0);

    // Act + Assert - back On, still inert; a future recipe entry picks the
    // gate up automatically with no further code.
    mine.SetOperational(true);
    expect(() => mine.Tick(1)).not.toThrow();
    expect(mine.dripElapsed).toBe(0);
    expect(mine.logElapsed).toBe(0);
  });

  // CAV-034: the depletion guard drive (the PJ-04 private-method pattern).
  // The off-by-one window in UpdateDepletion — the under-cap refusal line
  // — is only reachable by a direct drive: production past the cap always
  // enters through the tick boundary, whose own cap check already returned.
  // Driving the private method keeps the guard covered by behavior (no
  // istanbul-ignore) and pins the window: under-cap refuses, at-cap flips,
  // post-cap is idempotent.
  it('MOP-04: the depletion guard refuses below the cap and flips idempotently at it (CAV-032 window, direct drive)', () => {
    // Arrange - a built Coalmine with a materialized mesh (the texture arm
    // needs it) and the TextureService double recording GetMineTexture.
    class ProbeMine extends CoalMine {
      DriveUpdateDepletion(): void {
        (this as any).UpdateDepletion();
      }
    }
    const mine = buildMine(new ProbeMine(new Vector3(0, 0, 0)));
    mine.BuildObject();
    const getMineTexture = (TextureService as any).Instance.GetMineTexture as jest.Mock;

    // Act + Assert - under the cap: refused, no latch, no texture swap.
    mine.DriveUpdateDepletion();
    expect(mine.depleted).toBe(false);
    expect(getMineTexture).not.toHaveBeenCalledWith('Coalmine_depleted');

    // Act + Assert - at the cap: the latch flips ONCE and the texture arms.
    (mine as any).lifetimeProduced = MINE_LIFETIME_OUTPUT;
    mine.DriveUpdateDepletion();
    expect(mine.depleted).toBe(true);
    expect(getMineTexture).toHaveBeenCalledWith('Coalmine_depleted');
    const depletedArms = getMineTexture.mock.calls.filter((c: any[]) => c[0] === 'Coalmine_depleted').length;
    expect(depletedArms).toBe(1);

    // Act + Assert - already depleted: the idempotent early return (the
    // TickDepleted texture arm path) - no second arm.
    mine.DriveUpdateDepletion();
    const depletedArmsAfter = getMineTexture.mock.calls.filter((c: any[]) => c[0] === 'Coalmine_depleted').length;
    expect(depletedArmsAfter).toBe(1);
  });

  it('depletes on the cap-crossing drip and never produces beyond the lifetime limit', () => {
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    mine.lifetimeProduced = MINE_LIFETIME_OUTPUT - 1;

    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE * 2);

    expect(mine.lifetimeProduced).toBe(MINE_LIFETIME_OUTPUT);
    expect(mine.depleted).toBe(true);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(1);
  });

  it('retires a depleted mine only after both inventory slots are drained', () => {
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    mine.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    stockLogs(mine, 1);
    expect(InventoryService.Instance.Add(mine, ItemIds.Coal, 1)).toEqual({ accepted: 1, rejected: 0 });
    mine.depleted = true;

    mine.Tick(0.016);
    expect(mine.depletedJobRetired).toBe(false);
    expect(job.IsCompleted()).toBe(false);

    InventoryService.Instance.Remove(mine, ItemIds.Log, 1);
    InventoryService.Instance.Remove(mine, ItemIds.Coal, 1);
    mine.Tick(0.016);

    expect(mine.depletedJobRetired).toBe(true);
    expect(job.IsCompleted()).toBe(true);
  });
});

describe('Start-threshold latch (CAV-030 ML, AC-2)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('ML-01: the latch engages at exactly 21 Logs with a worker inside', () => {
    // Arrange - built Coalmine, worker assigned, threshold stock.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act - one tick: the latch updates before the gates.
    mine.Tick(0.016);

    // Assert
    expect(mine.productionEngaged).toBe(true);
  });

  it('ML-02: below the threshold the clock freezes - no drips, no consumption (AC-2)', () => {
    // Arrange - one Log short of the threshold.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS - 1);

    // Act - a full input interval of eligible time.
    mine.Tick(SECONDS_PER_INPUT_MINE);

    // Assert - nothing produced, nothing consumed, latch still disengaged.
    expect(mine.productionEngaged).toBe(false);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 1);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(0);
    expect(mine.dripElapsed).toBe(0);
    expect(mine.logElapsed).toBe(0);
  });

  it('ML-03: once engaged the latch holds below 21 - a mid-run dip does NOT stop the clock (AC-2)', () => {
    // Arrange - engaged at 22 Logs; one interval runs (5 drips, 1 Log).
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS + 1);
    mine.Tick(SECONDS_PER_INPUT_MINE + 2 * SECONDS_PER_OUTPUT_DRIP_MINE);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(5);

    // Act - the input dips far below the threshold mid-run (the fetch
    // pause shape); production must keep running.
    InventoryService.Instance.Remove(mine, ItemIds.Log, 13);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(8);
    mine.Tick(2 * SECONDS_PER_OUTPUT_DRIP_MINE);

    // Assert - two more drips landed while holding 8 Logs: the latch held.
    expect(mine.productionEngaged).toBe(true);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(7);
  });

  it('ML-04: emptying the input disengages; re-arming needs the full 21 again (AC-2)', () => {
    // Arrange - engaged at 21 Logs.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    mine.Tick(0.016);
    expect(mine.productionEngaged).toBe(true);

    // Act - the input empties (the haul-in dried up).
    InventoryService.Instance.Remove(mine, ItemIds.Log, MINE_START_THRESHOLD_LOGS);
    mine.Tick(0.016);

    // Assert - disengaged the moment the input emptied.
    expect(mine.productionEngaged).toBe(false);

    // Act - refill BELOW the threshold.
    stockLogs(mine, MINE_START_THRESHOLD_LOGS - 1);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    expect(mine.productionEngaged).toBe(false);

    // Act - top up to the threshold.
    stockLogs(mine, 1);
    mine.Tick(0.016);

    // Assert - re-armed exactly at 21.
    expect(mine.productionEngaged).toBe(true);
  });
});

describe('Mine production Tick (CAV-030 MW, AC-1)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MW-01: 50 s of in-mine delta drips exactly 5 Coal and consumes exactly 1 Log (product-fixed numbers)', () => {
    // Arrange - engaged mine, worker inside, threshold stock.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act - 50 s = 5 drip intervals (10 s) + 1 input interval remainder 20.
    mine.Tick(SECONDS_PER_INPUT_MINE + 2 * SECONDS_PER_OUTPUT_DRIP_MINE);

    // Assert - exactly 5 drips, exactly 1 Log, per-boundary remainders:
    // the drip remainder drained to 0; the log boundary crossed once with
    // 20 s of the 30 s slice still banked (50 - 30).
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(5);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 1);
    expect(mine.dripElapsed).toBeCloseTo(0, 5);
    expect(mine.logElapsed).toBeCloseTo(20, 5);
  });

  it('MW-02: processing pauses when the worker exits and resumes without loss (AC-1)', () => {
    // Arrange
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    const job = assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act - 10 s inside, 10 s outside (pause), 10 s inside.
    const worker = job.dwarfs[0];
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    worker.position.set(20, 20, 0);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    worker.position.set(0, 0, 0);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);

    // Assert - only 20 s of eligible time accumulated: 2 drips, no Log.
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(2);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS);

    // The remaining eligible time completes the first Log: 50 s of eligible
    // clock = 5 drip intervals + 1 input interval.
    mine.Tick(SECONDS_PER_INPUT_MINE);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(5);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 1);
  });

  it('MW-03: no assigned worker - the clock freezes even with the latch engaged', () => {
    // Arrange - engaged stock but no dwarf in the job.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    mine.Tick(0.016);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    mine.Tick(0.016);
    expect(mine.productionEngaged).toBe(true);

    // Act - long ticks with an empty dwarfs list.
    mine.Tick(SECONDS_PER_INPUT_MINE);
    mine.Tick(SECONDS_PER_INPUT_MINE);

    // Assert
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(0);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS);
    expect(mine.dripElapsed).toBe(0);
    expect(mine.logElapsed).toBe(0);
  });

  it('MW-04: an emptied input freezes the clock through the latch - progress is kept (AC-1)', () => {
    // Arrange - engaged and partway into an interval.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    mine.Tick(4);

    // Act - the input empties, then more eligible time passes.
    InventoryService.Instance.Remove(mine, ItemIds.Log, MINE_START_THRESHOLD_LOGS);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);

    // Assert - frozen at the 4 s progress: no drip, no loss.
    expect(mine.productionEngaged).toBe(false);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(0);
    expect(mine.dripElapsed).toBeCloseTo(4, 5);
    expect(mine.logElapsed).toBeCloseTo(4, 5);
  });

  it('MW-05: a saturated output freezes the clock at the boundary - the haul gate (AC-1)', () => {
    // Arrange - both output slots full (128 = 2 x 64), threshold stock.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    InventoryService.Instance.Add(mine, ItemIds.Coal, 128);
    expect(InventoryService.Instance.CanAccept(mine, ItemIds.Coal, 1)).toBe(0);

    // Act - a full input interval of eligible time.
    mine.Tick(SECONDS_PER_INPUT_MINE);

    // Assert - the Log survives; production is gated on output capacity:
    // the main gate fails BEFORE either accumulator advances, so both stay
    // at zero (progress preserved, nothing banked).
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(128);
    expect(mine.dripElapsed).toBeCloseTo(0, 5);
    expect(mine.logElapsed).toBeCloseTo(0, 5);
  });

  it('MW-06: sub-tick overshoot carries per boundary - the two slice sizes never cannibalize', () => {
    // Arrange
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act - three 10.5 s ticks (31.5 s total: 3 drip slices, 1 log slice).
    mine.Tick(10.5);
    mine.Tick(10.5);
    mine.Tick(10.5);

    // Assert - 3 drips landed, 1 Log consumed, each accumulator keeps its
    // own remainder (31.5 s total: drip 31.5 - 3x10 = 1.5 s, log 1.5 s).
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(3);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 1);
    expect(mine.dripElapsed).toBeCloseTo(1.5, 5);
    expect(mine.logElapsed).toBeCloseTo(1.5, 5);
  });

  it('MW-07: a long frame delta fires boundaries one at a time - exact totals, no partial writes (AC-3)', () => {
    // Arrange
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act - one 100 s frame: 10 drip slices, 3 log slices (90 s).
    mine.Tick(100);

    // Assert - 10 Coal dripped, 3 Logs consumed (18 left), remainder 10 s.
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(10);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 3);
    expect(mine.logElapsed).toBeCloseTo(10, 5);
  });

  it('MW-08: the drip/log parity sequence - three 10 s drips, the Log only on the fourth (no drift)', () => {
    // Arrange
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act + Assert - aligned ticks: coal rises 1 per tick, the Log count
    // moves only when the 30 s boundary crosses (3 drips per Log).
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(1);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(2);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(3);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 1);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(4);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 1);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(OUTPUT_PER_INPUT_MINE + 1);
  });

  it('MW-10: the output saturating MID-drip-loop stops the loop before a partial drip (boundary re-check)', () => {
    // Arrange - engaged mine; the output holds 127 of 128 (one drip fits).
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    InventoryService.Instance.Add(mine, ItemIds.Coal, 127);

    // Act - one long frame worth TWO drip intervals: the first drip fills
    // the output to 128, the second boundary's re-check finds no capacity
    // and returns mid-loop (line 144) - exactly 1 drip landed, no throw.
    mine.Tick(2 * SECONDS_PER_OUTPUT_DRIP_MINE);

    // Assert - 1 drip, remainder banked (progress kept, no partial write).
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(128);
    expect(mine.dripElapsed).toBeCloseTo(SECONDS_PER_OUTPUT_DRIP_MINE, 5);
  });

  it('MW-11: the input emptying MID-log-loop stops the loop before consuming thin air (boundary re-check)', () => {
    // Arrange - engaged mine holding exactly ONE Log (latch still engaged).
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    mine.Tick(0.016);
    InventoryService.Instance.Remove(mine, ItemIds.Log, MINE_START_THRESHOLD_LOGS - 1);

    // Act - one long frame worth TWO input intervals: the first boundary
    // consumes the last Log, the second boundary's re-check finds an empty
    // input and returns mid-loop (line 154) - no thin-air consumption.
    mine.Tick(2 * SECONDS_PER_INPUT_MINE);

    // Assert - exactly 1 Log consumed, the log remainder banked: the 30 s
    // boundary slice plus the 0.016 s the engagement tick banked before the
    // input emptied (progress kept, no partial write).
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(0);
    expect(mine.logElapsed).toBeCloseTo(SECONDS_PER_INPUT_MINE + 0.016, 5);
  });

  it('MW-09: a worker outside the footprint freezes the clock (position gate)', () => {
    // Arrange - the assigned worker parks off-footprint.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    const job = assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);
    job.dwarfs[0].position.set(5, 5, 0);

    // Act
    mine.Tick(SECONDS_PER_INPUT_MINE);

    // Assert
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(0);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS);
  });
});

describe('Pure completion steps (CAV-030 MT, AC-3 tripwires)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MT-01: DripOneOre lands exactly 1 Coal into the output slots (success branch)', () => {
    // Arrange - a built mine with 63 of 64 output capacity used.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    InventoryService.Instance.Add(mine, ItemIds.Coal, 127);

    // Act
    DripOneOre(mine, InventoryService.Instance);

    // Assert - exactly one more Coal fits and landed.
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(128);
  });

  it('MT-02: DripOneOre on a full output trips loudly - no duplication, no loss', () => {
    // Arrange - both output slots saturated.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    InventoryService.Instance.Add(mine, ItemIds.Coal, 128);

    // Act + Assert - the step throws instead of duplicating.
    expect(() => DripOneOre(mine, InventoryService.Instance)).toThrow(/capacity drifted/);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(128);
  });

  it('MT-03: ConsumeOneLog on an empty input trips loudly - no loss', () => {
    // Arrange - a built mine with an empty input.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));

    // Act + Assert - the step throws instead of consuming thin air.
    expect(() => ConsumeOneLog(mine, InventoryService.Instance)).toThrow(/without a Log/);
  });

  it('MT-04: ConsumeOneLog removes exactly 1 Log (success branch)', () => {
    // Arrange - one Log in the kind-gated input slot.
    const mine = buildMine(new CoalMine(new Vector3(0, 0, 0)));
    stockLogs(mine, 1);

    // Act
    ConsumeOneLog(mine, InventoryService.Instance);

    // Assert
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(0);
  });
});

describe('Ironmine parity (CAV-030 MP, AC-4)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MP-01: the Ironmine drips Iron on its own independent recipe entry', () => {
    // Arrange - the iron mine mirrors the coal arrangement.
    const mine = buildMine(new IronMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockLogs(mine, MINE_START_THRESHOLD_LOGS);

    // Act - 50 s of in-mine delta.
    mine.Tick(SECONDS_PER_INPUT_MINE + 2 * SECONDS_PER_OUTPUT_DRIP_MINE);

    // Assert - Iron (not Coal) dripped 5; the Log consumed once.
    expect(mine.recipe).not.toBeNull();
    expect(mine.recipe!.outputItem).toBe(ItemIds.Iron);
    expect(InventoryService.Instance.Count(mine, ItemIds.Iron)).toBe(5);
    expect(InventoryService.Instance.Count(mine, ItemIds.Coal)).toBe(0);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(MINE_START_THRESHOLD_LOGS - 1);
  });

    it('MP-02: the iron output slots are kind-gated - Coal is rejected, Iron accepted (AC-5)', () => {
    // Arrange - a built Ironmine.
    const mine = buildMine(new IronMine(new Vector3(0, 0, 0)));

    // Act + Assert - the output rows accept only the recipe's ore.
    expect(InventoryService.Instance.Add(mine, ItemIds.Coal, 1)).toEqual({ accepted: 0, rejected: 1 });
    expect(InventoryService.Instance.Add(mine, ItemIds.Iron, 1)).toEqual({ accepted: 1, rejected: 0 });
  });
});

// CAV-039 steel-mine parity (TC-01..TC-04): the Crystalmine runs the SAME
// shared machinery on its own recipe data - Steel in, Crystal out, 30 s per
// input, 15 s per drip (2 per input), 6-Steel start threshold.
describe('Crystalmine parity (CAV-039 MC)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MC-01: reaching state 6 registers exactly one ProductionJob - Steel in, Crystal out, idempotent (AC-1)', () => {
    // Arrange - a Crystalmine driven through the real six-stage build.
    const mine = buildMine(new CrystalMine(new Vector3(0, 0, 0)));

    // Act - many ticks, one registration.
    mine.Tick(0.016);
    mine.Tick(0.016);
    mine.Tick(0.016);

    // Assert - the MK contract holds on the new recipe data.
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    expect(job).toBeInstanceOf(ProductionJob);
    expect(job.building).toBe(mine);
    expect(job.recipe).toBe(mine.recipe);
    expect(mine.recipe!.inputItem).toBe(ItemIds.Steel);
    expect(mine.recipe!.outputItem).toBe(ItemIds.Crystal);
  });

    it('MC-02: 60 s of in-mine delta drips exactly 4 Crystal and consumes exactly 2 Steel (own cadence data)', () => {
    // Arrange - engaged mine (6 Steel >= threshold), worker inside.
    const mine = buildMine(new CrystalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockSteel(mine, MINE_START_THRESHOLD_STEEL);

    // Act - 60 s = 4 drip intervals (15 s) + 2 input intervals (30 s),
    // both boundary clocks draining to zero on this aligned frame.
    mine.Tick(SECONDS_PER_INPUT_MINE_STEEL + 2 * SECONDS_PER_OUTPUT_DRIP_MINE_STEEL);

    // Assert - exactly 4 drips (not the log mines' 5), exactly 2 Steel;
    // the remainders both banked to 0 (60 is a common multiple).
    expect(InventoryService.Instance.Count(mine, ItemIds.Crystal)).toBe(4);
    expect(InventoryService.Instance.Count(mine, ItemIds.Steel)).toBe(MINE_START_THRESHOLD_STEEL - 2);
    expect(InventoryService.Instance.Count(mine, ItemIds.Log)).toBe(0);
    expect(mine.dripElapsed).toBeCloseTo(0, 5);
    expect(mine.logElapsed).toBeCloseTo(0, 5);
  });

  it('MC-03: below the 6-Steel threshold the clock freezes; the latch arms at exactly 6 (AC-2)', () => {
    // Arrange - one Steel short of the threshold.
    const mine = buildMine(new CrystalMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockSteel(mine, MINE_START_THRESHOLD_STEEL - 1);

    // Act - a full input interval of eligible time.
    mine.Tick(SECONDS_PER_INPUT_MINE_STEEL);

    // Assert - nothing produced, nothing consumed, latch still disengaged.
    expect(mine.productionEngaged).toBe(false);
    expect(InventoryService.Instance.Count(mine, ItemIds.Steel)).toBe(MINE_START_THRESHOLD_STEEL - 1);
    expect(InventoryService.Instance.Count(mine, ItemIds.Crystal)).toBe(0);
    expect(mine.dripElapsed).toBe(0);
    expect(mine.logElapsed).toBe(0);

    // Act - top up to the threshold.
    stockSteel(mine, 1);
    mine.Tick(0.016);

    // Assert - armed exactly at 6.
    expect(mine.productionEngaged).toBe(true);
  });

  it('MC-04: the slot layout is kind-gated - input accepts only Steel, output only Crystal (AC-3)', () => {
    // Arrange - a built Crystalmine (1 input + 2 output slots from the recipe).
    const mine = buildMine(new CrystalMine(new Vector3(0, 0, 0)));

    // Act + Assert - non-recipe kinds are rejected on both rows.
    expect(InventoryService.Instance.Add(mine, ItemIds.Log, 1)).toEqual({ accepted: 0, rejected: 1 });
    expect(InventoryService.Instance.Add(mine, ItemIds.Coal, 1)).toEqual({ accepted: 0, rejected: 1 });
    expect(InventoryService.Instance.Add(mine, ItemIds.Steel, 1)).toEqual({ accepted: 1, rejected: 0 });
    expect(InventoryService.Instance.Add(mine, ItemIds.Crystal, 1)).toEqual({ accepted: 1, rejected: 0 });
    expect(InventoryService.Instance.Count(mine, ItemIds.Steel)).toBe(1);
    expect(InventoryService.Instance.Count(mine, ItemIds.Crystal)).toBe(1);
  });

  it('MC-05: processing pauses when the worker exits and resumes without loss (AC-1, steel cadence)', () => {
    // Arrange
    const mine = buildMine(new CrystalMine(new Vector3(0, 0, 0)));
    const job = assignWorkerInside(mine);
    stockSteel(mine, MINE_START_THRESHOLD_STEEL);

    // Act - 15 s inside, 15 s outside (pause), 15 s inside.
    const worker = job.dwarfs[0];
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE_STEEL);
    worker.position.set(20, 20, 0);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE_STEEL);
    worker.position.set(0, 0, 0);
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE_STEEL);

    // Assert - only 30 s of eligible time: 2 drips, the 30 s input boundary
    // crossed once (1 Steel), no remainders banked.
    expect(InventoryService.Instance.Count(mine, ItemIds.Crystal)).toBe(2);
    expect(InventoryService.Instance.Count(mine, ItemIds.Steel)).toBe(MINE_START_THRESHOLD_STEEL - 1);
    expect(mine.dripElapsed).toBeCloseTo(0, 5);
    expect(mine.logElapsed).toBeCloseTo(0, 5);
  });

  it('MC-06: the pure steps trip loudly on the crystal mine too (AC-3 invariant on the new data)', () => {
    // Arrange - a built Crystalmine.
    const mine = buildMine(new CrystalMine(new Vector3(0, 0, 0)));

    // Act + Assert - a drip without capacity throws; a consumption without
    // stock throws naming the recipe's input item.
    InventoryService.Instance.Add(mine, ItemIds.Crystal, 128);
    expect(() => DripOneOre(mine, InventoryService.Instance)).toThrow(/capacity drifted/);
    expect(() => ConsumeOneLog(mine, InventoryService.Instance)).toThrow(/without a Steel/);

    // Act - the success branches on the steel data.
    stockSteel(mine, 1);
    ConsumeOneLog(mine, InventoryService.Instance);
    expect(InventoryService.Instance.Count(mine, ItemIds.Steel)).toBe(0);
  });
});

// CAV-039 steel-mine parity (TC-02): the Mithrilmine - Steel in, the NEW
// Mithril item out, the same shared machinery and steel cadence data.
describe('Mithrilmine parity (CAV-039 MM)', () => {
  beforeEach(() => {
    setupTextureDouble();
    JobService.Setup();
    InventoryService.Setup();
  });

  it('MM-01: reaching state 6 registers exactly one ProductionJob - Steel in, the new Mithril out (AC-1)', () => {
    // Arrange - a Mithrilmine driven through the real six-stage build.
    const mine = buildMine(new MithrilMine(new Vector3(0, 0, 0)));

    // Act - many ticks, one registration.
    mine.Tick(0.016);
    mine.Tick(0.016);
    mine.Tick(0.016);

    // Assert - one job over the new recipe data; the output kind is the
    // appended Mithril member (distinct from every pre-existing item).
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    expect(job.building).toBe(mine);
    expect(job.recipe).toBe(mine.recipe);
    expect(mine.recipe!.inputItem).toBe(ItemIds.Steel);
    expect(mine.recipe!.outputItem).toBe(ItemIds.Mithril);
    expect(ItemIds.Mithril).not.toBe(ItemIds.Crystal);
    expect(ItemIds.Mithril).not.toBe(ItemIds.Coal);
    expect(ItemIds.Mithril).not.toBe(ItemIds.Iron);
  });

    it('MM-02: 60 s of in-mine delta drips exactly 4 Mithril and consumes exactly 2 Steel (own cadence data)', () => {
    // Arrange - engaged mine, worker inside.
    const mine = buildMine(new MithrilMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockSteel(mine, MINE_START_THRESHOLD_STEEL);

    // Act - 60 s = 4 drip intervals (15 s) + 2 input intervals (30 s).
    mine.Tick(SECONDS_PER_INPUT_MINE_STEEL + 2 * SECONDS_PER_OUTPUT_DRIP_MINE_STEEL);

    // Assert - Mithril (not Crystal) dripped 4; the Steel consumed twice.
    expect(InventoryService.Instance.Count(mine, ItemIds.Mithril)).toBe(4);
    expect(InventoryService.Instance.Count(mine, ItemIds.Crystal)).toBe(0);
    expect(InventoryService.Instance.Count(mine, ItemIds.Steel)).toBe(MINE_START_THRESHOLD_STEEL - 2);
    expect(mine.dripElapsed).toBeCloseTo(0, 5);
    expect(mine.logElapsed).toBeCloseTo(0, 5);
  });

  it('MM-03: the slot layout is kind-gated - input accepts only Steel, output only Mithril (AC-3)', () => {
    // Arrange - a built Mithrilmine.
    const mine = buildMine(new MithrilMine(new Vector3(0, 0, 0)));

    // Act + Assert - non-recipe kinds are rejected on both rows.
    expect(InventoryService.Instance.Add(mine, ItemIds.Log, 1)).toEqual({ accepted: 0, rejected: 1 });
    expect(InventoryService.Instance.Add(mine, ItemIds.Coal, 1)).toEqual({ accepted: 0, rejected: 1 });
    expect(InventoryService.Instance.Add(mine, ItemIds.Steel, 1)).toEqual({ accepted: 1, rejected: 0 });
    expect(InventoryService.Instance.Add(mine, ItemIds.Mithril, 1)).toEqual({ accepted: 1, rejected: 0 });
  });

  it('MM-04: the latch engages at exactly 6 Steel; 5 Steel freeze the clock (AC-2)', () => {
    // Arrange - one Steel short of the threshold.
    const mine = buildMine(new MithrilMine(new Vector3(0, 0, 0)));
    assignWorkerInside(mine);
    stockSteel(mine, MINE_START_THRESHOLD_STEEL - 1);

    // Act - a full drip interval of eligible time below the threshold.
    mine.Tick(SECONDS_PER_OUTPUT_DRIP_MINE_STEEL);

    // Assert - frozen below the threshold.
    expect(mine.productionEngaged).toBe(false);
    expect(InventoryService.Instance.Count(mine, ItemIds.Mithril)).toBe(0);

    // Act + Assert - top up to the threshold: armed exactly at 6.
    stockSteel(mine, 1);
    mine.Tick(0.016);
    expect(mine.productionEngaged).toBe(true);
  });

  it('MM-05: a saturated output trips DripOneOre loudly on the mithril mine (AC-3 invariant)', () => {
    // Arrange - a built Mithrilmine with both output slots full.
    const mine = buildMine(new MithrilMine(new Vector3(0, 0, 0)));
    InventoryService.Instance.Add(mine, ItemIds.Mithril, 128);

    // Act + Assert - the step throws instead of duplicating.
    expect(() => DripOneOre(mine, InventoryService.Instance)).toThrow(/capacity drifted/);
    expect(InventoryService.Instance.Count(mine, ItemIds.Mithril)).toBe(128);
  });
});
