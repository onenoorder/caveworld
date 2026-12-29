import { MeshBasicMaterial, Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses require cycle from the services side first is the established
// convention (Building.test / Plant.test / Woodworks.test).
import { JobService, InventoryService, TextureService } from '_services/index';
import { Steelworks, ProduceOneSteel } from './Steelworks';
import { ItemIds } from '_utilities/Enums';
import { SlotStatus } from '_buildings/inventory/IInventory';
import {
  SECONDS_PER_STEELWORKS_CYCLE, IRON_PER_STEEL, COAL_PER_STEEL,
  PRODUCTION_RECIPES,
} from '_buildings/inventory/ProductionRecipes';
import { ProductionJob } from '_jobs/index';
import { IDwarf } from '_dwarfs/index';

// CAV-031 test design suites SDW (Steelworks Tick) and STK (slot layout) —
// the Woodworks WDK/PJ clone with the dual-input gates:
//   SDW-01..16: registration gate, exact timing, per-condition pause gates
//               (each input kind short, output rejecting), atomic completion
//               triple, sub-tick overshoot carry, tripwires, frames.
//   STK-01..02: kind-gated 3-slot layout, multi-cycle conservation +
//               duplication tripwire.
// Real services throughout; the worker is an IDwarf-shaped position stub
// (the GoodsPrepJob/Woodworks.test precedent).

function makeSteelworks(): Steelworks {
  const steelworks = new Steelworks(new Vector3(0, 0, 0));
  steelworks.state = 4;
  return steelworks;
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

// Stock one full cycle through the real InventoryService (built-state gate
// on): 3 Iron + 2 Coal, the recipe's per-cycle quantities.
function stockCycle(steelworks: Steelworks): void {
  expect(InventoryService.Instance.Add(steelworks, ItemIds.Iron, IRON_PER_STEEL))
    .toEqual({ accepted: IRON_PER_STEEL, rejected: 0 });
  expect(InventoryService.Instance.Add(steelworks, ItemIds.Coal, COAL_PER_STEEL))
    .toEqual({ accepted: COAL_PER_STEEL, rejected: 0 });
}

describe('Steelworks production (CAV-031 SDW)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
  });

  it('SDW-01: exports the story constants — 60 s per cycle, 3 iron + 2 coal (AC-3)', () => {
    // Arrange + Act + Assert — the fixed numbers, pinned at the consumer.
    expect(SECONDS_PER_STEELWORKS_CYCLE).toBe(60);
    expect(IRON_PER_STEEL).toBe(3);
    expect(COAL_PER_STEEL).toBe(2);
  });

  it('SDW-02: Tick below state 4 registers no job — nothing joins the queue unbuilt (AC-1)', () => {
    // Arrange — an unbuilt Steelworks (born state 0).
    const steelworks = new Steelworks(new Vector3(0, 0, 0));
    expect(steelworks.state).toBe(0);

    // Act
    steelworks.Tick(1);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  it('SDW-03: reaching state 4 registers exactly one ProductionJob; Tick is idempotent (AC-1)', () => {
    // Arrange
    const steelworks = makeSteelworks();

    // Act — many ticks, one registration.
    steelworks.Tick(0.016);
    steelworks.Tick(0.016);
    steelworks.Tick(0.016);

    // Assert — the Woodworks registration shape, mirrored exactly.
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    expect(job).toBeInstanceOf(ProductionJob);
    expect(job.building).toBe(steelworks);
    expect(job.recipe).toBe(steelworks.recipe);
    expect(job.dwarfsLimit).toBe(1);
    expect(job.IsCompleted()).toBe(false);
  });

  it('SDW-04: the worker slot holds exactly one dwarf — IsFull hides the job from a second (AC-1)', () => {
    // Arrange
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const first = makeDwarf(0, 0);
    const second = makeDwarf(5, 5);

    // Act + Assert — one slot, shape-based dispatch (the WDK-04 clone).
    expect(job.IsFull()).toBe(false);
    job.AddDwarf(first);
    expect(job.dwarfs).toEqual([first]);
    expect(job.IsFull()).toBe(true);
    expect(job.CanAssign(second)).toBe(true);
    expect(job.dwarfs).toHaveLength(1);
  });

  it('SDW-05: 60 s of in-building delta completes exactly one cycle — 3 iron + 2 coal into 1 steel (AC-3)', () => {
    // Arrange — built Steelworks, one assigned worker inside, one full cycle stocked.
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockCycle(steelworks);

    // Act — just under the threshold: nothing moves.
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE - 0.1);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(3);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(2);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(0);

    // Across it: exactly one atomic cycle.
    steelworks.Tick(0.1);

    // Assert — exact consumption and yield.
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(1);
    expect(InventoryService.Instance.GetBuildingStock(steelworks)[2])
      .toEqual({ itemType: ItemIds.Steel, count: 1, status: SlotStatus.Partial });
  });

  it('SDW-06: processing pauses when the worker exits and resumes on re-entry with progress kept (AC-4)', () => {
    // Arrange
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);
    stockCycle(steelworks);

    // Act — 30 s inside, 30 s outside (pause), 30 s inside.
    steelworks.Tick(30);
    expect(steelworks.processingElapsed).toBeCloseTo(30, 5);
    worker.position.set(20, 20, 0);
    steelworks.Tick(30);
    // The elapsed froze mid-cycle while the worker was out.
    expect(steelworks.processingElapsed).toBeCloseTo(30, 5);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(0);
    worker.position.set(0, 0, 0);
    steelworks.Tick(30);

    // Assert — exactly 60 eligible seconds: one cycle completed.
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(1);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(0);
  });

  it('SDW-07: no assigned worker — elapsed freezes even with both inputs stocked (AC-4)', () => {
    // Arrange
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    stockCycle(steelworks);

    // Act — long ticks with an empty dwarfs list.
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);

    // Assert — nothing produced, nothing removed.
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(3);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(2);
  });

  it('SDW-08: elapsed freezes when Iron is short even with Coal stocked (AC-4 per-kind gate)', () => {
    // Arrange — Coal at quantity, Iron one short (2 of 3).
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 2);
    InventoryService.Instance.Add(steelworks, ItemIds.Coal, 2);

    // Act — two full cycles of eligible time.
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE * 2);

    // Assert — frozen: nothing consumed from either kind.
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(2);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(2);
    expect(steelworks.processingElapsed).toBe(0);
  });

  it('SDW-08b: elapsed freezes when Coal is short even with Iron stocked (AC-4 per-kind gate)', () => {
    // Arrange — Iron at quantity, Coal one short (1 of 2).
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 3);
    InventoryService.Instance.Add(steelworks, ItemIds.Coal, 1);

    // Act
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE * 2);

    // Assert
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(3);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(1);
    expect(steelworks.processingElapsed).toBe(0);
  });

  it('SDW-09: elapsed freezes when the output slot cannot accept the next steel (haul-gate)', () => {
    // Arrange — saturate the single output slot (64 = full).
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockCycle(steelworks);
    InventoryService.Instance.Add(steelworks, ItemIds.Steel, 64);

    // Act
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);

    // Assert — both inputs survive; production is gated on output capacity.
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(3);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(2);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(64);
  });

  it('SDW-10: sub-tick overshoot carries into the next cycle (no drift, no burst)', () => {
    // Arrange — three cycles of inputs stocked.
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 9);
    InventoryService.Instance.Add(steelworks, ItemIds.Coal, 6);

    // Act — 3 cycles over 3 overshooting ticks (60.5 s each).
    steelworks.Tick(60.5);
    steelworks.Tick(60.5);
    steelworks.Tick(60.5);

    // Assert — exactly 3 cycles consumed; each 0.5 s overshoot banked.
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(3);
    expect(steelworks.processingElapsed).toBeCloseTo(1.5, 5);
  });

  it('SDW-11: producing without the iron input trips loudly (the AC-5 duplication tripwire)', () => {
    // Arrange — the boundary helper driven directly against an empty input.
    const steelworks = makeSteelworks();

    // Act + Assert — the triple throws instead of duplicating.
    expect(() => ProduceOneSteel(steelworks, InventoryService.Instance)).toThrow(/without 3 Iron/);
  });

  it('SDW-11b: producing without the coal input trips loudly mid-triple — iron stays put (AC-5)', () => {
    // Arrange — iron stocked, coal missing: the triple must throw BETWEEN
    // its removals, leaving the already-removed iron removed (the loud
    // failure is the contract; the gate-first Tick never reaches this path).
    const steelworks = makeSteelworks();
    stockCycle(steelworks);
    InventoryService.Instance.Remove(steelworks, ItemIds.Coal, 2);

    // Act + Assert
    expect(() => ProduceOneSteel(steelworks, InventoryService.Instance)).toThrow(/without 2 Coal/);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(0);
  });

  it('SDW-12: a full output trips the boundary loudly (AC-5 loss tripwire)', () => {
    // Arrange — the output slot saturated; both inputs stocked.
    const steelworks = makeSteelworks();
    stockCycle(steelworks);
    InventoryService.Instance.Add(steelworks, ItemIds.Steel, 64);

    // Act + Assert — the triple throws instead of losing stock.
    expect(() => ProduceOneSteel(steelworks, InventoryService.Instance)).toThrow(/capacity drifted/);
  });

  it('SDW-13: a concrete factory without a recipe entry fails loudly at construction (fail-safe)', () => {
    // Arrange — the recipe data removed (the Woodworks config-error contract:
    // every Steelworks is productive; absence is a config error, not the
    // inert-mine null contract).
    const recipes = { ...PRODUCTION_RECIPES };
    delete (PRODUCTION_RECIPES as any).Steelworks;

    // Act + Assert — the constructor trips instead of degrading silently.
    expect(() => new Steelworks(new Vector3(0, 0, 0))).toThrow(/No production recipe/);

    (PRODUCTION_RECIPES as any).Steelworks = recipes.Steelworks;
  });

  it('SDW-14: processing cycles textures 4 through 15 every 0.2 s', () => {
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);
    stockCycle(steelworks);

    expect(steelworks.processingFrame).toBe(3);
    steelworks.Tick(0.2);
    expect(steelworks.processingFrame).toBe(5);
    steelworks.Tick(2.0);
    expect(steelworks.processingFrame).toBe(15);
    steelworks.Tick(0.2);
    expect(steelworks.processingFrame).toBe(4);
  });

  it('SDW-14a: the completing Build tick paints processing frame 3 — the border frame (delta-driven, no wall-clock)', () => {
    // Arrange — a TextureService double first (CreateMaterial reads it during
    // BuildObject), then the building's mesh assembled (the state-4 border).
    const fakeTexture = { dispose: jest.fn() } as any;
    const getBuildingTexture = jest.fn(() => fakeTexture);
    (TextureService as any).Instance = {
      GetBuildingTexture: getBuildingTexture,
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    };
    const steelworks = makeSteelworks();
    steelworks.BuildObject();

    // Act — the completing Build tick sets the idle processing frame.
    steelworks.Build(1);

    // Assert — frame 3 is painted by name through the service boundary.
    expect(steelworks.processingFrame).toBe(3);
    expect(getBuildingTexture).toHaveBeenCalledWith('Steelworks3');
    expect(((steelworks.object.material as MeshBasicMaterial).map as any)).toBe(fakeTexture);
  });

  it('SDW-14b: SetProcessingFrame guards mesh-less and service-less renders (jsdom-safe Tick)', () => {
    // Arrange — no BuildObject, no TextureService.Instance: Tick must stay
    // pure state (the frame counter), never touch a render surface.
    (TextureService as any).Instance = undefined;
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockCycle(steelworks);

    // Act — process across frame boundaries and a cycle completion; every
    // SetProcessingFrame call hits the geometry guard (no object) and the
    // service guard (no Instance).
    expect(() => steelworks.Tick(2.0)).not.toThrow();
    expect(() => steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE)).not.toThrow();

    // Assert — the state machine advanced on the plain field only.
    expect(steelworks.processingFrame).toBe(3);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(1);

    // The mesh guard: an object without a material short-circuits before
    // the service lookup.
    (steelworks as any).object = {};
    expect(() => steelworks.Tick(0.016)).not.toThrow();
  });

  it('SDW-15: processing returns to texture 3 when it finishes or pauses', () => {
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    stockCycle(steelworks);

    steelworks.Tick(0.2);
    expect(steelworks.processingFrame).toBe(5);

    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(1);
    steelworks.Tick(0.016);
    // Inputs consumed: the next tick is a pause — frame 3.
    expect(steelworks.processingFrame).toBe(3);
  });

  it('SDW-16: SetProcessingFrame ignores frame paints below state 4 (the pre-completion guard)', () => {
    // Arrange — a pre-completion Steelworks with a bare mesh stub. Every
    // public path gates frame painting on state 4 (AdvanceProcessingFrame
    // returns before painting; Build's paint sits behind its own state-4
    // check), so this guard is the defensive last line — pinned directly
    // here (coverage by behavior, no istanbul-ignore).
    const steelworks = new Steelworks(new Vector3(0, 0, 0));
    steelworks.state = 2;
    (steelworks as any).object = { material: {}, geometry: {} } as any;
    steelworks.processingFrame = 3;
    const getBuildingTexture = jest.fn();
    (TextureService as any).Instance = { GetBuildingTexture: getBuildingTexture };

    // Act
    (steelworks as any).SetProcessingFrame(5);

    // Assert — the guard returned early: no texture lookup, no mesh write,
    // the counter untouched.
    expect(getBuildingTexture).not.toHaveBeenCalled();
    expect((steelworks as any).object.material.map).toBeUndefined();
    expect(steelworks.processingFrame).toBe(3);
  });
});

// CAV-031 test design suite STK: the dual-input slot layout (AC-2) and the
// multi-cycle conservation invariant (R1) over the real kind-gated slots.
describe('Steelworks slot layout and conservation (CAV-031 STK)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
  });

  it('STK-01: the inventory exposes exactly 3 kind-gated slots — Iron, Coal, Steel (AC-2)', () => {
    // Arrange — a built Steelworks: GetSlotCount resolves 3 via the recipe
    // (2 input entries + 1 output), GetSlotAllowedKinds projects them in
    // recipe order.
    const steelworks = makeSteelworks();

    // Act + Assert — 3 slots; each accepts exactly its kind (one 64-stack);
    // any foreign kind finds no slot.
    expect(steelworks.inventory.GetSlots()).toHaveLength(3);
    expect(InventoryService.Instance.CanAccept(steelworks, ItemIds.Iron, 64)).toBe(64);
    expect(InventoryService.Instance.CanAccept(steelworks, ItemIds.Coal, 64)).toBe(64);
    expect(InventoryService.Instance.CanAccept(steelworks, ItemIds.Steel, 64)).toBe(64);
    expect(InventoryService.Instance.CanAccept(steelworks, ItemIds.Planks, 1)).toBe(0);

    // Slot rows in projection order: Iron, Coal, Steel — full at 64 each.
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 64);
    InventoryService.Instance.Add(steelworks, ItemIds.Coal, 64);
    InventoryService.Instance.Add(steelworks, ItemIds.Steel, 64);
    const stock = InventoryService.Instance.GetBuildingStock(steelworks);
    expect(stock).toEqual([
      { itemType: ItemIds.Iron, count: 64, status: SlotStatus.Full },
      { itemType: ItemIds.Coal, count: 64, status: SlotStatus.Full },
      { itemType: ItemIds.Steel, count: 64, status: SlotStatus.Full },
    ]);
  });

  it('STK-02a: four cycles over 12 iron + 8 coal conserve exactly — 4 steel, zero residue (R1)', () => {
    // Arrange
    const steelworks = makeSteelworks();
    steelworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    job.AddDwarf(makeDwarf(0, 0));
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 12);
    InventoryService.Instance.Add(steelworks, ItemIds.Coal, 8);

    // Act — four full cycles.
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);
    steelworks.Tick(SECONDS_PER_STEELWORKS_CYCLE);

    // Assert — the consumed/produced ledger balances with nothing left over.
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(0);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(4);
  });

  it('STK-02b: a boundary shortfall after iron removal trips instead of duplicating (R1 tripwire)', () => {
    // Arrange — iron present, coal drained under the boundary (the drift
    // the gate-first Tick makes unreachable; the invariant must still hold).
    const steelworks = makeSteelworks();
    stockCycle(steelworks);
    InventoryService.Instance.Remove(steelworks, ItemIds.Coal, 2);

    // Act + Assert — loud failure, and the triple leaves no partial state
    // behind beyond its first removal (no duplication, no phantom steel).
    expect(() => ProduceOneSteel(steelworks, InventoryService.Instance)).toThrow(/without 2 Coal/);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Steel)).toBe(0);
  });
});
