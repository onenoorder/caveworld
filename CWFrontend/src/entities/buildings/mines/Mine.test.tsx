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
  MINE_START_THRESHOLD_LOGS,
  SECONDS_PER_INPUT_MINE_STEEL, SECONDS_PER_OUTPUT_DRIP_MINE_STEEL,
  MINE_START_THRESHOLD_STEEL,
} from '_buildings/inventory/ProductionRecipes';
import { ProductionJob } from '_jobs/index';
import { IDwarf } from '_dwarfs/index';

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

// Build a mine through the real Build path: six stages, state 6 at the end.
function buildMine<T extends Mine>(mine: T): T {
  mine.BuildObject();
  for (let stage = 0; stage < 6; stage++) {
    mine.Build(mine.buildTotal / 6);
  }
  expect(mine.state).toBe(6);
  return mine;
}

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
