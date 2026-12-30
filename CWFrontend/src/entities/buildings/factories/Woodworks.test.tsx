import { MeshBasicMaterial, Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses require cycle from the services side first is the established
// convention (Building.test / Plant.test) — importing the factories leaf
// first leaves Factory extending an unfinished re-export.
import { JobService, InventoryService, TextureService } from '_services/index';
import { Woodworks, ProduceOneLog } from './Woodworks';
import { ItemIds } from '_utilities/Enums';
import { SlotStatus } from '_buildings/inventory/IInventory';
import { SECONDS_PER_LOG, PLANKS_PER_LOG, PRODUCTION_RECIPES } from '_buildings/inventory/ProductionRecipes';
import { ProductionJob } from '_jobs/index';
import { IDwarf } from '_dwarfs/index';

// CAV-027 test design suites WDK (Woodworks Tick) and PJ (production job,
// shared suite file — the two sides of the same state machine):
//   TC-W1..W7: registration gate, exact timing, pause/resume, atomic
//              completion pair, sub-tick overshoot carry, tripwires.
//   TC-J1..J5: single-worker limit, no-job-while-unbuilt, persistence.
// Real services throughout; the worker is an IDwarf-shaped position stub —
// the Tick gate reads position only (GoodsPrepJob.test dwarf stub precedent).

function makeWoodworks(): Woodworks {
  const woodworks = new Woodworks(new Vector3(0, 0, 0));
  woodworks.state = 4;
  return woodworks;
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

// Stock one input log through the real InventoryService (built-state gate on).
function stockLog(woodworks: Woodworks): void {
  const result = InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
  expect(result).toEqual({ accepted: 1, rejected: 0 });
}

// Move the worker outside the footprint (the pause gate).
function workerOff(woodworks: Woodworks, job: ProductionJob): void {
  job.dwarfs[0].position.set(20, 20, 0);
}

describe('Woodworks production (CAV-027 WDK/PJ)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
  });

  it('WDK-14: processing cycles textures 4 through 15 every 0.2 s', () => {
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);
    stockLog(woodworks);

    expect(woodworks.processingFrame).toBe(3);
    woodworks.Tick(0.2);
    expect(woodworks.processingFrame).toBe(5);
    woodworks.Tick(2.0);
    expect(woodworks.processingFrame).toBe(15);
    woodworks.Tick(0.2);
    expect(woodworks.processingFrame).toBe(4);
  });

  it('WDK-15: processing returns to texture 3 when it finishes or pauses', () => {
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockLog(woodworks);

    woodworks.Tick(0.2);
    expect(woodworks.processingFrame).toBe(5);

    woodworks.Tick(SECONDS_PER_LOG);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(4);
    woodworks.Tick(0.016);
    expect(woodworks.processingFrame).toBe(3);
  });

  it('WDK-14a: the completion Build tick paints processing frame 3 — the border frame (delta-driven, no wall-clock)', () => {
    // Arrange — a TextureService double first (CreateMaterial reads it during
    // BuildObject), then the building's mesh assembled (the state-4 border).
    const fakeTexture = { dispose: jest.fn() } as any;
    const getBuildingTexture = jest.fn(() => fakeTexture);
    (TextureService as any).Instance = {
      GetBuildingTexture: getBuildingTexture,
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
    const woodworks = makeWoodworks();
    woodworks.BuildObject();

    // Act — the completing Build tick sets the idle processing frame.
    woodworks.Build(1);

    // Assert — frame 3 is painted by name through the service boundary.
    expect(woodworks.processingFrame).toBe(3);
    expect(getBuildingTexture).toHaveBeenCalledWith('Woodworks3');
    expect(((woodworks.object.material as MeshBasicMaterial).map as any)).toBe(fakeTexture);
  });

  it('WDK-14b: SetProcessingFrame guards mesh-less and service-less renders (jsdom-safe Tick)', () => {
    // Arrange — no BuildObject, no TextureService.Instance: Tick must stay
    // pure state (the frame counter), never touch a render surface.
    (TextureService as any).Instance = undefined;
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockLog(woodworks);

    // Act — process across a frame boundary and a log completion; every
    // SetProcessingFrame call hits the geometry guard (no object) and the
    // service guard (no Instance).
    expect(() => woodworks.Tick(2.0)).not.toThrow();
    expect(() => woodworks.Tick(SECONDS_PER_LOG)).not.toThrow();

    // Assert — the state machine advanced on the plain field only.
    expect(woodworks.processingFrame).toBe(3);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(PLANKS_PER_LOG);

    // The mesh guard: an object without a material (a stripped or not-yet-
    // assembled mesh) short-circuits before the service lookup.
    (woodworks as any).object = {};
    expect(() => woodworks.Tick(0.016)).not.toThrow();
  });

  it('WDK-14c: processing paints animated frames through the texture service when a mesh exists', () => {
    // Arrange — a TextureService double first (CreateMaterial reads it during
    // BuildObject), then mesh + service: the full render path of the swap line.
    const fakeTexture = { dispose: jest.fn() } as any;
    const getBuildingTexture = jest.fn(() => fakeTexture);
    (TextureService as any).Instance = {
      GetBuildingTexture: getBuildingTexture,
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
    const woodworks = makeWoodworks();
    woodworks.BuildObject();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockLog(woodworks);

    // Act — two frames advance (offset 1 → frame 5 painted, then 6), the
    // pause returns to frame 3.
    woodworks.Tick(0.2);
    expect(getBuildingTexture).toHaveBeenLastCalledWith('Woodworks5');
    expect(((woodworks.object.material as MeshBasicMaterial).map as any)).toBe(fakeTexture);
    woodworks.Tick(0.2);
    expect(getBuildingTexture).toHaveBeenLastCalledWith('Woodworks6');

    workerOff(woodworks, job);
    woodworks.Tick(0.2);
    expect(getBuildingTexture).toHaveBeenLastCalledWith('Woodworks3');
  });

  it('WDK-01: exports the story constants — 30 s per log, 4 planks per log (AC-2, AC-3)', () => {
    // Arrange + Act + Assert — the fixed numbers, pinned at the consumer.
    expect(SECONDS_PER_LOG).toBe(30);
    expect(PLANKS_PER_LOG).toBe(4);
  });

  it('WDK-02: Tick below state 4 registers no job — nothing joins the queue unbuilt (AC-1)', () => {
    // Arrange — an unbuilt Woodworks (born state 0).
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    expect(woodworks.state).toBe(0);

    // Act
    woodworks.Tick(1);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  it('WDK-16: Tick below state 4 preserves the construction texture', () => {
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.object = {
      material: {},
      geometry: {},
    } as any;
    const getBuildingTexture = jest.fn();
    (TextureService as unknown as { Instance: TextureService }).Instance =
      { GetBuildingTexture: getBuildingTexture } as unknown as TextureService;

    woodworks.Tick(1);

    expect(getBuildingTexture).not.toHaveBeenCalledWith('Woodworks3');
  });

  it('WDK-03: reaching state 4 registers exactly one ProductionJob; Tick is idempotent (AC-1)', () => {
    // Arrange
    const woodworks = makeWoodworks();

    // Act — many ticks, one registration.
    woodworks.Tick(0.016);
    woodworks.Tick(0.016);
    woodworks.Tick(0.016);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    expect(job).toBeInstanceOf(ProductionJob);
    expect(job.building).toBe(woodworks);
    expect(job.dwarfsLimit).toBe(1);
    expect(job.IsCompleted()).toBe(false);
  });

  it('WDK-04: the worker slot holds exactly one dwarf — IsFull hides the job from a second (AC-1)', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const first = makeDwarf(0, 0);
    const second = makeDwarf(5, 5);

    // Act — normal dispatch shape: AddDwarf fills the single slot.
    expect(job.IsFull()).toBe(false);
    job.AddDwarf(first);
    expect(job.dwarfs).toEqual([first]);

    // Assert — the second dwarf sees a full job.
    expect(job.IsFull()).toBe(true);
    expect(job.CanAssign(second)).toBe(true); // shape-based dispatch — the gate is IsFull
    expect(job.dwarfs).toHaveLength(1);
  });

  it('WDK-05: 30 s of in-building delta completes exactly one log into exactly 4 planks (AC-2, AC-3)', () => {
    // Arrange — built Woodworks, one assigned worker inside, one input log.
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockLog(woodworks);

    // Act — just under the threshold, then across it.
    woodworks.Tick(SECONDS_PER_LOG - 0.1);
    let stock = InventoryService.Instance.GetBuildingStock(woodworks);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(1);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(0);

    woodworks.Tick(0.1);

    // Assert — exactly one log consumed, exactly four planks produced.
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(0);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(4);
    stock = InventoryService.Instance.GetBuildingStock(woodworks);
    expect(stock[2]).toEqual({ itemType: ItemIds.Planks, count: 4, status: SlotStatus.Partial });
  });

  it('WDK-06: processing pauses when the worker exits and resumes on re-entry (AC-3)', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);
    stockLog(woodworks);

    // Act — 10 s inside, 10 s outside (pause), 10 s inside.
    woodworks.Tick(10);
    worker.position.set(20, 20, 0);
    woodworks.Tick(10);
    worker.position.set(0, 0, 0);
    woodworks.Tick(10);

    // Assert — only 20 s of eligible time accumulated: no log completed.
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(0);

    // The remaining 10 s inside completes the log.
    woodworks.Tick(10);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(4);
  });

  it('WDK-07: no assigned worker — elapsed freezes even with input stock (AC-3)', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    stockLog(woodworks);

    // Act — long ticks with an empty dwarfs list.
    woodworks.Tick(SECONDS_PER_LOG);
    woodworks.Tick(SECONDS_PER_LOG);

    // Assert
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(0);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(1);
  });

  it('WDK-08: elapsed freezes when the input is empty (AC-2 precondition)', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));

    // Act — worker inside but no logs.
    woodworks.Tick(SECONDS_PER_LOG * 2);

    // Assert — nothing produced, nothing removed.
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(0);
  });

  it('WDK-09: elapsed freezes when the output cannot accept the next yield (haul-gate)', () => {
    // Arrange — saturate both output slots with Planks (128 = full output).
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockLog(woodworks);
    InventoryService.Instance.Add(woodworks, ItemIds.Planks, 128);

    // Act
    woodworks.Tick(SECONDS_PER_LOG);

    // Assert — the log survives; production is gated on the output capacity.
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(1);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(128);
  });

  it('WDK-10: sub-tick overshoot carries into the next log (no drift, no burst)', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 3);

    // Act — 3 logs over 3 overshooting cycles (30.5 s each = 91.5 s total).
    woodworks.Tick(30.5);
    woodworks.Tick(30.5);
    woodworks.Tick(30.5);

    // Assert — exactly 3 logs consumed (each 0.5 s overshoot carries into the
    // next cycle: after 3 logs, 3 × 0.5 s remain banked).
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(0);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(12);
    expect(woodworks.processingElapsed).toBeCloseTo(1.5, 5);
  });

  it('WDK-11: producing without an input log trips loudly (the AC-2 duplication tripwire)', () => {
    // Arrange — the boundary helper driven directly against an empty input
    // (the eligibility gate never reaches the boundary without stock; the
    // invariant itself must still trip if the input ever runs dry under it).
    const woodworks = makeWoodworks();

    // Act + Assert — the pair throws instead of duplicating.
    expect(() => ProduceOneLog(woodworks, InventoryService.Instance)).toThrow(/without a Log/);
  });

  it('WDK-13: a concrete factory without a recipe entry fails loudly at construction (fail-safe)', () => {
    // Arrange — a Stoneworks-shaped name with no recipe data (the data-only
    // generalization path a follow-up story would extend).
    const recipes = { ...PRODUCTION_RECIPES };
    delete (PRODUCTION_RECIPES as any).Woodworks;

    // Act + Assert — the constructor trips instead of degrading silently.
    expect(() => new Woodworks(new Vector3(0, 0, 0))).toThrow(/No production recipe/);

    (PRODUCTION_RECIPES as any).Woodworks = recipes.Woodworks;
  });

  it('WDK-12: a full output trips the boundary loudly (AC-2 loss tripwire)', () => {
    // Arrange — the output slots saturated; the input holds the log.
    const woodworks = makeWoodworks();
    stockLog(woodworks);
    InventoryService.Instance.Add(woodworks, ItemIds.Planks, 128);

    // Act + Assert — the pair throws instead of losing stock.
    expect(() => ProduceOneLog(woodworks, InventoryService.Instance)).toThrow(/capacity drifted/);
  });

  it('PJ-01: Work regenerates an OperateProductionTask whenever the stack drains (persistent job)', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const dwarf = makeDwarf(0, 0);

    // Act — three successive Work calls across "cycles".
    const first = job.Work(dwarf);
    const second = job.Work(dwarf);
    const third = job.Work(dwarf);

    // Assert — every handout is a fresh goal, none null: the job never runs
    // dry (IsCompleted stays false; JobService.Find never removes it).
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(third).not.toBeNull();
    expect(job.IsCompleted()).toBe(false);
    expect(job.tasks.Size()).toBe(0);
  });

  it('PJ-02: the job rides the queue forever — Find returns it each decision point (AC-1 persistence)', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const dwarf = makeDwarf(0, 0);

    // Act — JobService.Find over many decision points.
    const found1 = JobService.Instance.Find(dwarf);
    const found2 = JobService.Instance.Find(dwarf);

    // Assert — still queued, still dispatchable to the same (only) slot.
    expect(found1).not.toBeNull();
    expect(found2).not.toBeNull();
    expect(JobService.Instance.jobs).toHaveLength(1);
  });

  it('PJ-03: the job binds the recipe — position/name mirror the building', () => {
    // Arrange
    const woodworks = makeWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;

        // Act + Assert
    expect(job.recipe).toBe(woodworks.recipe);
    expect(job.name).toBe('Woodworks');
    expect(job.position).toEqual(woodworks.position);
    expect(job.height).toBe(3);
    expect(job.width).toBe(5);
  });

  it('PJ-04: SetProcessingFrame ignores frame paints below state 4 (the pre-completion guard)', () => {
    // Arrange — a pre-completion Woodworks with a bare mesh stub. Every
    // public path gates frame painting on state 4 (AdvanceProcessingFrame
    // returns before painting; Build's paint sits behind its own state-4
    // check), so this guard is the defensive last line — pinned directly
    // here (coverage by behavior, no istanbul-ignore).
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 2;
    (woodworks as any).object = { material: {}, geometry: {} } as any;
    woodworks.processingFrame = 3;
    const getBuildingTexture = jest.fn();
    (TextureService as any).Instance = { GetBuildingTexture: getBuildingTexture };

    // Act
    (woodworks as any).SetProcessingFrame(5);

    // Assert — the guard returned early: no texture lookup, no mesh write,
    // the counter untouched.
        expect(getBuildingTexture).not.toHaveBeenCalled();
    expect((woodworks as any).object.material.map).toBeUndefined();
    expect(woodworks.processingFrame).toBe(3);
  });

  // CAV-034 (architecture D3): the OFF freeze is DELIVERED, not added —
  // no flag conjunct exists in the Tick. The gate chain (assignment
  // blocked + release empties `dwarfs`) hands the freeze to the existing
  // worker-presence gate. These tests assert that delivered behavior with
  // an empty roster under OFF (TC-U26/TC-U29/TC-U30).
  describe('Woodworks OFF freeze (CAV-034, delivered by D3 composition)', () => {
    beforeEach(() => {
      JobService.Setup();
      InventoryService.Setup();
    });

    it('CAV-034 (TC-U30): OFF mid-accumulator does NOT freeze the clock - the next tick completes the boundary, then the gate freezes', () => {
      // Arrange — worker inside, one input log, 29 s banked (the 0.016 s
      // registration tick carries no delta: the roster is still empty).
      const woodworks = makeWoodworks();
      woodworks.Tick(0.016);
      const job = JobService.Instance.jobs[0] as ProductionJob;
      job.AddDwarf(makeDwarf(0, 0));
      stockLog(woodworks);
      woodworks.Tick(29);
      expect(woodworks.processingElapsed).toBeCloseTo(29, 3);

      // Act — the toggle lands mid-step; the flag has no Tick conjunct
      // (D3), so the roster is still populated and the boundary fires.
      woodworks.SetOperational(false);
      woodworks.Tick(1);

      // Assert — input consumed, output added: the in-progress step
      // completed normally (AC5 — exactly what a naive flag conjunct
      // would have wedged).
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(0);
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(4);

      // Act/Assert — once the release path empties the roster (the
      // boundary is where the dwarf detaches), the same gate freezes:
      // further ticks consume nothing and the remainder is kept.
      woodworks.Tick(60);
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(0);
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(4);
    });

    it('CAV-034 (TC-U26): OFF with the roster emptied - no input consumed, no output added, accumulator frozen (AC3)', () => {
      // Arrange — one log stocked; the roster empties (assignment blocked
      // by the gate + release at the boundary — the empty-roster state the
      // release path produces).
      const woodworks = makeWoodworks();
      woodworks.Tick(0.016);
      stockLog(woodworks);
      woodworks.SetOperational(false);

      // Act — long ticks under OFF.
      woodworks.Tick(SECONDS_PER_LOG);
      woodworks.Tick(SECONDS_PER_LOG);

      // Assert — stocks hold still; the WDK-07 shape is the OFF freeze.
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(1);
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(0);
    });

    it('CAV-034 (TC-U29): freeze → resume continues from the kept accumulator - no reset, no duplication (AC4)', () => {
      // Arrange — bank 20 s of the 30 s log; then OFF freezes the clock.
      const woodworks = makeWoodworks();
      woodworks.Tick(0.016);
      const job = JobService.Instance.jobs[0] as ProductionJob;
      const worker = makeDwarf(0, 0);
      job.AddDwarf(worker);
      stockLog(woodworks);
      woodworks.Tick(20);
      const frozenAt = woodworks.processingElapsed;
      expect(frozenAt).toBeGreaterThan(0);

      // Act — OFF: the boundary release empties the roster and the clock
      // freezes on the kept value.
      woodworks.SetOperational(false);
      job.Release(worker);
      woodworks.Tick(60);
      expect(woodworks.processingElapsed).toBe(frozenAt);

      // Act — ON + the worker re-enters the reopened slot (the dispatch
      // shape): accumulation resumes from the kept value; 10 s more
      // crosses the 30 s boundary exactly once.
      woodworks.SetOperational(true);
      job.AddDwarf(worker);
      woodworks.Tick(10);

      // Assert — exactly one log completed across freeze and resume: no
      // loss (the banked 20 s still counted), no duplication.
      expect(woodworks.processingElapsed).toBeCloseTo(0, 3);
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(0);
      expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(4);
    });
  });
});
