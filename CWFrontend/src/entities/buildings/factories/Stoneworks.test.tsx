import { MeshBasicMaterial, Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses require cycle from the services side first is the established
// convention (Building.test / Plant.test) — importing the factories leaf
// first leaves Factory extending an unfinished re-export.
import { JobService, InventoryService, TextureService } from '_services/index';
import { Stoneworks, ProduceOneStone } from './Stoneworks';
import { ItemIds } from '_utilities/Enums';
import { SlotStatus } from '_buildings/inventory/IInventory';
import {
  ProductionRecipe, SECONDS_PER_STONE, BRICKS_PER_STONE, PRODUCTION_RECIPES,
  GetProductionRecipe, GetSlotAllowedKinds,
} from '_buildings/inventory/ProductionRecipes';
import { BUILDING_SLOT_COUNTS, GetSlotCount } from '_buildings/inventory/BuildingInventoryConfig';
import { ProductionJob } from '_jobs/index';
import { IDwarf } from '_dwarfs/index';

// CAV-028 test design suites WDK (Stoneworks Tick) and PJ (production job,
// shared suite file — the two sides of the same state machine), the Woodworks
// precedent with stone parameters:
//   TC-R1..R5: recipe data, slot kinds/count, constants, loud failure.
//   TC-W1..W10: registration gate, exact timing (45 s), pause/resume, atomic
//               completion pair, sub-tick overshoot carry, tripwires, frames.
//   TC-J1..J6: single-worker limit, no-job-while-unbuilt, persistence.
// Real services throughout; the worker is an IDwarf-shaped position stub —
// the Tick gate reads position only (GoodsPrepJob.test dwarf stub precedent).

function makeStoneworks(): Stoneworks {
  const stoneworks = new Stoneworks(new Vector3(0, 0, 0));
  stoneworks.state = 4;
  return stoneworks;
}

// A dwarf-shaped stub parked at (x, y); the Tick gate and the job assign
// logic read only position/carried fields.
function makeDwarf(x: number, y: number): IDwarf {
  return {
    position: new Vector3(x, y, 0),
    carriedItem: null,
    carriedCount: 0,
    dugCells: 0,
  } as unknown as IDwarf;
}

// Stock one input stone through the real InventoryService (built-state gate on).
function stockStone(stoneworks: Stoneworks): void {
  const result = InventoryService.Instance.Add(stoneworks, ItemIds.Stone, 1);
  expect(result).toEqual({ accepted: 1, rejected: 0 });
}

// Move the worker outside the footprint (the pause gate).
function workerOff(stoneworks: Stoneworks, job: ProductionJob): void {
  job.dwarfs[0].position.set(20, 20, 0);
}

describe('Stoneworks production (CAV-028 WDK/PJ)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
  });

  it('TC-R1: the Stoneworks recipe is Stone -> 4 Bricks over 45 s with 2+2 slots (AC-4, AC-6, AC-7)', () => {
    // Arrange + Act
    const recipe = GetProductionRecipe('Stoneworks');

    // Assert
    expect(recipe).not.toBeNull();
    const stoneworks = recipe as ProductionRecipe;
    expect(stoneworks.inputItem).toBe(ItemIds.Stone);
    expect(stoneworks.outputItem).toBe(ItemIds.Brick);
    expect(stoneworks.outputPerInput).toBe(4);
    expect(stoneworks.secondsPerInput).toBe(45);
    expect(stoneworks.inputSlots).toBe(2);
    expect(stoneworks.outputSlots).toBe(2);
  });

  it('TC-R2: slot kinds project Stone rows 0-1, Brick rows 2-3 (AC-6)', () => {
    // Arrange + Act + Assert
    expect(GetSlotAllowedKinds('Stoneworks')).toEqual([
      ItemIds.Stone, ItemIds.Stone,
      ItemIds.Brick, ItemIds.Brick,
    ]);
  });

  it('TC-R3: GetSlotCount consults the recipe (4) and the shadow table row is gone (AC-6)', () => {
    // Arrange + Act + Assert — single source of truth: the recipe.
    expect(GetSlotCount('Stoneworks')).toBe(4);
    expect(BUILDING_SLOT_COUNTS).not.toHaveProperty('Stoneworks');
  });

  it('TC-R4: exports the story constants — 45 s per stone, 4 bricks per stone (AC-4)', () => {
    // Arrange + Act + Assert — the fixed numbers, pinned at the consumer.
    expect(SECONDS_PER_STONE).toBe(45);
    expect(BRICKS_PER_STONE).toBe(4);
    expect(PRODUCTION_RECIPES.Stoneworks.secondsPerInput).toBe(SECONDS_PER_STONE);
    expect(PRODUCTION_RECIPES.Stoneworks.outputPerInput).toBe(BRICKS_PER_STONE);
  });

  it('TC-R5: a Stoneworks without a recipe entry fails loudly at construction (fail-safe)', () => {
    // Arrange — strip the recipe data (the data-only generalization path).
    const recipes = { ...PRODUCTION_RECIPES };
    delete (PRODUCTION_RECIPES as any).Stoneworks;

    // Act + Assert — the constructor trips instead of degrading silently.
    expect(() => new Stoneworks(new Vector3(0, 0, 0))).toThrow(/No production recipe/);

    (PRODUCTION_RECIPES as any).Stoneworks = recipes.Stoneworks;
  });

  it('TC-W10: processing cycles textures 4 through 15 every 0.2 s', () => {
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);
    stockStone(stoneworks);

    expect(stoneworks.processingFrame).toBe(3);
    stoneworks.Tick(0.2);
    expect(stoneworks.processingFrame).toBe(5);
    stoneworks.Tick(2.0);
    expect(stoneworks.processingFrame).toBe(15);
    stoneworks.Tick(0.2);
    expect(stoneworks.processingFrame).toBe(4);
  });

  it('TC-W10: processing returns to texture 3 when it finishes or pauses', () => {
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockStone(stoneworks);

    stoneworks.Tick(0.2);
    expect(stoneworks.processingFrame).toBe(5);

    stoneworks.Tick(SECONDS_PER_STONE);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(4);
    stoneworks.Tick(0.016);
    expect(stoneworks.processingFrame).toBe(3);
  });

  it('TC-W10a: the completion Build tick paints processing frame 3 — the border frame (delta-driven, no wall-clock)', () => {
    // Arrange — a TextureService double first (CreateMaterial reads it during
    // BuildObject), then the building's mesh assembled (the state-4 border).
    const fakeTexture = { dispose: jest.fn() } as any;
    const getBuildingTexture = jest.fn(() => fakeTexture);
    (TextureService as any).Instance = {
      GetBuildingTexture: getBuildingTexture,
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
    const stoneworks = makeStoneworks();
    stoneworks.BuildObject();

    // Act — the completing Build tick sets the idle processing frame.
    stoneworks.Build(1);

    // Assert — frame 3 is painted by name through the service boundary.
    expect(stoneworks.processingFrame).toBe(3);
    expect(getBuildingTexture).toHaveBeenCalledWith('Stoneworks3');
    expect(((stoneworks.object.material as MeshBasicMaterial).map as any)).toBe(fakeTexture);
  });

  it('TC-W10b: SetProcessingFrame guards mesh-less and service-less renders (jsdom-safe Tick)', () => {
    // Arrange — no BuildObject, no TextureService.Instance: Tick must stay
    // pure state (the frame counter), never touch a render surface.
    (TextureService as any).Instance = undefined;
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockStone(stoneworks);

    // Act — process across a frame boundary and a stone completion; every
    // SetProcessingFrame call hits the geometry guard (no object) and the
    // service guard (no Instance).
    expect(() => stoneworks.Tick(2.0)).not.toThrow();
    expect(() => stoneworks.Tick(SECONDS_PER_STONE)).not.toThrow();

    // Assert — the state machine advanced on the plain field only.
    expect(stoneworks.processingFrame).toBe(3);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(4);

    // The mesh guard: an object without a material (a stripped or not-yet-
    // assembled mesh) short-circuits before the service lookup.
    (stoneworks as any).object = {};
    expect(() => stoneworks.Tick(0.016)).not.toThrow();
  });

  it('TC-W10c: processing paints animated frames through the texture service when a mesh exists', () => {
    // Arrange — a TextureService double first (CreateMaterial reads it during
    // BuildObject), then mesh + service: the full render path of the swap line.
    const fakeTexture = { dispose: jest.fn() } as any;
    const getBuildingTexture = jest.fn(() => fakeTexture);
    (TextureService as any).Instance = {
      GetBuildingTexture: getBuildingTexture,
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
    const stoneworks = makeStoneworks();
    stoneworks.BuildObject();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockStone(stoneworks);

    // Act — two frames advance (offset 1 → frame 5 painted, then 6), the
    // pause returns to frame 3.
    stoneworks.Tick(0.2);
    expect(getBuildingTexture).toHaveBeenLastCalledWith('Stoneworks5');
    expect(((stoneworks.object.material as MeshBasicMaterial).map as any)).toBe(fakeTexture);
    stoneworks.Tick(0.2);
    expect(getBuildingTexture).toHaveBeenLastCalledWith('Stoneworks6');

    workerOff(stoneworks, job);
    stoneworks.Tick(0.2);
    expect(getBuildingTexture).toHaveBeenLastCalledWith('Stoneworks3');
  });

  it('TC-J2: Tick below state 4 registers no job — nothing joins the queue unbuilt (AC-3)', () => {
    // Arrange — an unbuilt Stoneworks (born state 0).
    const stoneworks = new Stoneworks(new Vector3(0, 0, 0));
    expect(stoneworks.state).toBe(0);

    // Act
    stoneworks.Tick(1);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  it('TC-B1: construction textures 0-3 stay visible until the Stoneworks is built', () => {
    const fakeTexture = { dispose: jest.fn() } as any;
    const getBuildingTexture = jest.fn(() => fakeTexture);
    const getBuildingTextureWithState = jest.fn(() => fakeTexture);
    (TextureService as any).Instance = {
      GetBuildingTexture: getBuildingTexture,
      GetBuildingTextureWithState: getBuildingTextureWithState,
    };
    const stoneworks = new Stoneworks(new Vector3(0, 0, 0));
    stoneworks.BuildObject();

    expect(stoneworks.state).toBe(0);
    stoneworks.Tick(1);
    expect(getBuildingTexture).not.toHaveBeenCalled();

    for (let state = 1; state <= 3; state += 1) {
      stoneworks.Build(stoneworks.buildTotal / 4);
      expect(stoneworks.state).toBe(state);
      expect(getBuildingTextureWithState).toHaveBeenLastCalledWith('Stoneworks', state);
      stoneworks.Tick(1);
      expect(getBuildingTexture).not.toHaveBeenCalled();
    }
  });

  it('TC-J1: reaching state 4 registers exactly one ProductionJob; Tick is idempotent (AC-3)', () => {
    // Arrange
    const stoneworks = makeStoneworks();

    // Act — many ticks, one registration.
    stoneworks.Tick(0.016);
    stoneworks.Tick(0.016);
    stoneworks.Tick(0.016);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    expect(job).toBeInstanceOf(ProductionJob);
    expect(job.building).toBe(stoneworks);
    expect(job.dwarfsLimit).toBe(1);
    expect(job.IsCompleted()).toBe(false);
  });

  it('TC-J5: the worker slot holds exactly one dwarf — IsFull hides the job from a second (AC-3)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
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

  it('TC-W1: 45 s of in-building delta completes exactly one stone into exactly 4 bricks (AC-4)', () => {
    // Arrange — built Stoneworks, one assigned worker inside, one input stone.
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockStone(stoneworks);

    // Act — just under the threshold, then across it.
    stoneworks.Tick(SECONDS_PER_STONE - 0.1);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(1);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(0);

    stoneworks.Tick(0.1);

    // Assert — exactly one stone consumed, exactly four bricks produced.
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(0);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(4);
  });

  it('TC-W5: the stone being worked stays visible in its input slot until its brick lands (honest WIP)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockStone(stoneworks);

    // Act — mid-stone: 20 s of eligible hold.
    stoneworks.Tick(20);

    // Assert — the input slot still shows the stone; no brick yet; no
    // hidden work-in-progress row.
    const midStock = InventoryService.Instance.GetBuildingStock(stoneworks);
    expect(midStock[0]).toEqual({ itemType: ItemIds.Stone, count: 1, status: SlotStatus.Partial });
    expect(midStock[2]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });

    // The boundary moves the stone to a brick — stock counts are the signal.
    stoneworks.Tick(25);
    const doneStock = InventoryService.Instance.GetBuildingStock(stoneworks);
    expect(doneStock[0]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    expect(doneStock[2]).toEqual({ itemType: ItemIds.Brick, count: 4, status: SlotStatus.Partial });
  });

  it('TC-W2/W3: processing pauses when the worker exits and resumes on re-entry (AC-4)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);
    stockStone(stoneworks);

    // Act — 20 s inside, 20 s outside (pause), 20 s inside.
    stoneworks.Tick(20);
    worker.position.set(20, 20, 0);
    stoneworks.Tick(20);
    worker.position.set(0, 0, 0);
    stoneworks.Tick(20);

    // Assert — only 40 s of eligible time accumulated: no stone completed.
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(0);

    // The remaining 5 s inside completes the stone (resume, not restart).
    stoneworks.Tick(5);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(4);
  });

  it('TC-W8: no assigned worker — elapsed freezes even with input stock (AC-3, AC-4)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    stockStone(stoneworks);

    // Act — long ticks with an empty dwarfs list.
    stoneworks.Tick(SECONDS_PER_STONE);
    stoneworks.Tick(SECONDS_PER_STONE);

    // Assert
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(0);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(1);
    expect(JobService.Instance.jobs).toHaveLength(1); // the job stays registered
  });

  it('TC-W9: elapsed freezes when the input is empty (AC-4 precondition)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));

    // Act — worker inside but no stones.
    stoneworks.Tick(SECONDS_PER_STONE * 2);

    // Assert — nothing produced, nothing removed.
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(0);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(0);
  });

  it('TC-W9: elapsed freezes when the output cannot accept the next brick (haul-gate)', () => {
    // Arrange — saturate both output slots with Brick (128 = full output).
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockStone(stoneworks);
    InventoryService.Instance.Add(stoneworks, ItemIds.Brick, 128);

    // Act
    stoneworks.Tick(SECONDS_PER_STONE);

    // Assert — the stone survives; production is gated on the output capacity.
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(1);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(128);
  });

  it('TC-W6: sub-tick overshoot carries into the next stone (no drift, no burst)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    InventoryService.Instance.Add(stoneworks, ItemIds.Stone, 3);

    // Act — 3 stones over 3 overshooting cycles (45.5 s each = 136.5 s total).
    stoneworks.Tick(45.5);
    stoneworks.Tick(45.5);
    stoneworks.Tick(45.5);

    // Assert — exactly 3 stones consumed (each 0.5 s overshoot carries into
    // the next cycle: after 3 stones, 3 × 0.5 s remain banked).
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(0);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(12);
    expect(stoneworks.processingElapsed).toBeCloseTo(1.5, 5);
  });

  it('TC-W7: producing without an input stone trips loudly (the duplication tripwire)', () => {
    // Arrange — the boundary helper driven directly against an empty input
    // (the eligibility gate never reaches the boundary without stock; the
    // invariant itself must still trip if the input ever runs dry under it).
    const stoneworks = makeStoneworks();

    // Act + Assert — the pair throws instead of duplicating.
    expect(() => ProduceOneStone(stoneworks, InventoryService.Instance)).toThrow(/without a Stone/);
  });

  it('TC-W7: a full output trips the boundary loudly (AC-5 loss tripwire)', () => {
    // Arrange — the output slots saturated; the input holds the stone.
    const stoneworks = makeStoneworks();
    stockStone(stoneworks);
    InventoryService.Instance.Add(stoneworks, ItemIds.Brick, 128);

    // Act + Assert — the pair throws instead of losing stock.
    expect(() => ProduceOneStone(stoneworks, InventoryService.Instance)).toThrow(/capacity drifted/);
  });

  it('TC-W4: the completion pair is exact across a series — 3 stones in, 12 bricks out, nothing lost', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    InventoryService.Instance.Add(stoneworks, ItemIds.Stone, 3);

    // Act — drive the pure pair three times (the AC-5 invariant surface).
    ProduceOneStone(stoneworks, InventoryService.Instance);
    ProduceOneStone(stoneworks, InventoryService.Instance);
    ProduceOneStone(stoneworks, InventoryService.Instance);

    // Assert — conservation: exactly -3 Stone, +12 Brick, no duplication.
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(0);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(12);
  });

  it('TC-J6: Work regenerates an OperateProductionTask whenever the stack drains (persistent job)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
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

  it('TC-J4: the job rides the queue forever — Find returns it each decision point (AC-3 persistence)', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const dwarf = makeDwarf(0, 0);

    // Act — JobService.Find over many decision points.
    const found1 = JobService.Instance.Find(dwarf);
    const found2 = JobService.Instance.Find(dwarf);

    // Assert — still queued, still dispatchable to the same (only) slot.
    expect(found1).not.toBeNull();
    expect(found2).not.toBeNull();
    expect(JobService.Instance.jobs).toHaveLength(1);
  });

  it('TC-J3: the job binds the recipe — position/name mirror the building', () => {
    // Arrange
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;

        // Act + Assert
    expect(job.recipe).toBe(stoneworks.recipe);
    expect(job.name).toBe('Stoneworks');
    expect(job.position).toEqual(stoneworks.position);
    expect(job.height).toBe(3);
    expect(job.width).toBe(5);
  });

  it('TC-J7: SetProcessingFrame ignores frame paints below state 4 (the pre-completion guard)', () => {
    // Arrange — a pre-completion Stoneworks with a bare mesh stub. Every
    // public path gates frame painting on state 4 (AdvanceProcessingFrame
    // returns before painting; Build's paint sits behind its own state-4
    // check), so this guard is the defensive last line — pinned directly
    // here (coverage by behavior, no istanbul-ignore).
    const stoneworks = new Stoneworks(new Vector3(0, 0, 0));
    stoneworks.state = 2;
    (stoneworks as any).object = { material: {}, geometry: {} } as any;
    stoneworks.processingFrame = 3;
    const getBuildingTexture = jest.fn();
    (TextureService as any).Instance = { GetBuildingTexture: getBuildingTexture };

    // Act
    (stoneworks as any).SetProcessingFrame(5);

    // Assert — the guard returned early: no texture lookup, no mesh write,
    // the counter untouched.
    expect(getBuildingTexture).not.toHaveBeenCalled();
    expect((stoneworks as any).object.material.map).toBeUndefined();
    expect(stoneworks.processingFrame).toBe(3);
  });

  // CAV-034 (TC-U27): the Stoneworks OFF freeze — the same delivered D3
  // composition as the Woodworks (no flag conjunct; the empty roster
  // engages the existing worker-presence gate). Stocks hold still and the
  // accumulator freezes with progress kept while OFF.
  it('CAV-034 (TC-U27): OFF with the roster emptied - stocks unchanged, accumulator frozen with progress kept (AC3)', () => {
    // Arrange — a built Stoneworks with one input stone; no worker (the
    // post-release state); toggle OFF.
    const stoneworks = makeStoneworks();
    stoneworks.Tick(0.016);
    stockStone(stoneworks);
    stoneworks.SetOperational(false);
    const frozenAt = stoneworks.processingElapsed;

    // Act — long ticks under OFF.
    stoneworks.Tick(SECONDS_PER_STONE);
    stoneworks.Tick(SECONDS_PER_STONE);

    // Assert — nothing consumed, nothing produced, accumulator untouched.
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(1);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Brick)).toBe(0);
        expect(stoneworks.processingElapsed).toBe(frozenAt);
  });
});
