import { MeshBasicMaterial, Vector3 } from 'three';
import { Factory } from './Factory';
import { JobService, InventoryService, TextureService } from '_services/index';
import { ProductionJob } from '_jobs/ProductionJob';
import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe, GetRecipeInputs,
  IRON_PER_STEEL, COAL_PER_STEEL, SECONDS_PER_STEELWORKS_CYCLE,
} from '_buildings/inventory/ProductionRecipes';

// CAV-031 (architecture D3): the Steelworks is the game's first dual-input
// production building - the landed Woodworks/Stoneworks clone (Factory/
// IFactory stay untouched, honoring the family's no-generalization scope)
// with the one structural extension: the precondition gate requires BOTH
// input entries at their per-cycle quantities, not just one input kind.
// The class owns two things in its Tick:
//
// Registration: when the building reaches state 4 and no job is registered
// yet, EnsureProductionJob constructs the ProductionJob and queues it (the
// Woodworks/TreeForest self-registration precedent). Nothing is visible to
// JobService.Find before state 4; the call is idempotent.
//
// Processing: recipe-driven - 60 s per cycle (delta-accumulated, the
// SleepGoal/TickHarvest precedent - no wall-clock), producing 1 Steel per
// cycle from 3 Iron + 2 Coal into the kind-gated output slot, advanced ONLY
// while the assigned worker stands inside the footprint (the position gate:
// exit pauses, re-entry resumes - AC-4 with no extra state; elapsed lives on
// the building, so goal churn, sleep preemption, and phase resets never lose
// mid-cycle progress) AND every input entry holds its qtyPerCycle AND the
// output can accept the next yield. Any miss freezes the clock with progress
// kept (AC-4 pause; per-entry Count/CanAccept reads, Iron short freezes even
// when Coal is stocked and vice versa).
//
// The completion triple Remove(Iron, 3) + Remove(Coal, 2) + Add(Steel, 1) is
// precondition-checked inside one Tick call (single-threaded; no goal
// interleaves mid-Tick) and trips loudly on any shortfall - a partial
// production would mean duplication or loss (AC-5; the ProduceOneLog
// loud-failure precedent). The helper below is the single completion point,
// kept pure (no gates) so the AC-5 invariant is directly testable
// (TC-I1..I4) without forcing the eligibility gates to fail - coverage by
// behavior, never istanbul-ignore.
class Steelworks extends Factory {
  // The recipe resolved once at construction (name is immutable per building).
  recipe: ProductionRecipe;
  processingElapsed: number = 0;
  processingFrame: number = 3;
  processingFrameElapsed: number = 0;
  private productionJob: ProductionJob | null = null;

  constructor(position: Vector3) {
    super('Steelworks', position, 3, 5, 1, 16);

    const recipe = GetProductionRecipe(this.name);
    if (!recipe) {
      throw new Error(`No production recipe configured for ${this.name}`);
    }
    this.recipe = recipe;
  }

  // CAV-031 (architecture D3): idempotent self-registration at completion -
  // the Woodworks precedent verbatim, one worker (AC-1).
  EnsureProductionJob(): void {
    if (this.state < 4) {
      return;
    }
    if (this.productionJob) {
      return;
    }

    this.productionJob = new ProductionJob(this, this.recipe);
    JobService.Instance.AddJob(this.productionJob);
  }

  Build(delta: number): void {
    super.Build(delta);
    if (this.state === 4) {
      this.SetProcessingFrame(3);
    }
  }

  Tick(delta: number): void {
    this.EnsureProductionJob();

    if (!this.productionJob || this.productionJob.dwarfs.length === 0) {
      this.AdvanceProcessingFrame(delta, false);
      return;
    }

    // Precondition gate - a worker is assigned, stands inside the footprint,
    // EVERY input entry holds its per-cycle quantity (3 Iron + 2 Coal - one
    // kind short freezes even when the other is stocked, AC-4), and the
    // output can accept the next cycle's steel. Elapsed freezes whenever any
    // of these break, with mid-cycle progress kept.
    const worker = this.productionJob.dwarfs[0];
    const service = InventoryService.Instance;
    if (!this.IsWorkerInside(worker.position) ||
        !this.HasAllInputs(service) ||
        service.CanAccept(this, ItemIds.Steel, 1) < 1) {
      this.AdvanceProcessingFrame(delta, false);
      return;
    }

    this.AdvanceProcessingFrame(delta, true);
    this.processingElapsed += delta;
    if (this.processingElapsed < SECONDS_PER_STEELWORKS_CYCLE) {
      return;
    }

    // Cycle boundary - the atomic completion triple, precondition-checked
    // (AC-3/AC-5). Sub-tick overshoot carries into the next cycle.
    ProduceOneSteel(this, service);
    this.processingElapsed -= SECONDS_PER_STEELWORKS_CYCLE;
    this.processingFrameElapsed = 0;
    this.SetProcessingFrame(3);
  }

  // The dual-input precondition: every recipe input entry at its
  // qtyPerCycle (architecture D3 - the single-input clones check one kind
  // inline; the first dual-input building reads the normalized entries, so
  // the gate stays data-driven in recipe order).
  private HasAllInputs(service: InventoryService): boolean {
    for (const entry of GetRecipeInputs(this.recipe)) {
      if (service.Count(this, entry.item) < entry.qtyPerCycle) {
        return false;
      }
    }
    return true;
  }

  private AdvanceProcessingFrame(delta: number, isProcessing: boolean): void {
    if (this.state !== 4) {
      this.processingFrameElapsed = 0;
      return;
    }
    if (!isProcessing) {
      this.processingFrameElapsed = 0;
      this.SetProcessingFrame(3);
      return;
    }

    this.processingFrameElapsed += delta;
    const frameOffset = Math.floor(this.processingFrameElapsed / 0.2);
    const frame = 4 + (frameOffset % 12);
    if (frame !== this.processingFrame) {
      this.SetProcessingFrame(frame);
    }
  }

  private SetProcessingFrame(frame: number): void {
    if (this.state !== 4) {
      return;
    }
    this.processingFrame = frame;
    if (!this.object ||
        !this.object.material ||
        !this.object.geometry) {
      return;
    }
    const textureService = (TextureService as unknown as { Instance?: TextureService }).Instance;
    if (!textureService) {
      return;
    }
    (this.object.material as MeshBasicMaterial).map =
      textureService.GetBuildingTexture(this.name + frame.toString());
  }

  // The cell-containment test (the EntityService.GetBuildingAt convention):
  // the worker's cell must lie within the footprint.
  private IsWorkerInside(position: Vector3): boolean {
    const cellX = Math.floor(position.x);
    const cellY = Math.floor(position.y);
    return cellX >= Math.floor(this.position.x) &&
      cellX < Math.floor(this.position.x) + this.width &&
      cellY >= Math.floor(this.position.y) &&
      cellY < Math.floor(this.position.y) + this.height;
  }
}

// The cycle-boundary completion triple (architecture D4): remove exactly
// IRON_PER_STEEL Iron, remove exactly COAL_PER_STEEL Coal, add exactly 1
// Steel to the kind-gated output slot. Every shortfall trips loudly - a
// silent partial production would mean stock duplication or loss (AC-5).
// Extracted as a pure function of (building, service) so the invariant suite
// drives it directly; gate-first advancement (the Tick's precondition gate)
// makes a boundary-time shortfall a drift tripwire, never an expected path.
export function ProduceOneSteel(steelworks: Steelworks, service: InventoryService): void {
  const removedIron = service.Remove(steelworks, ItemIds.Iron, IRON_PER_STEEL);
  if (removedIron.removed !== IRON_PER_STEEL) {
    throw new Error(`Steelworks produced without ${IRON_PER_STEEL} Iron in its input slots (removed ${removedIron.removed})`);
  }

  const removedCoal = service.Remove(steelworks, ItemIds.Coal, COAL_PER_STEEL);
  if (removedCoal.removed !== COAL_PER_STEEL) {
    throw new Error(`Steelworks produced without ${COAL_PER_STEEL} Coal in its input slots (removed ${removedCoal.removed})`);
  }

  const added = service.Add(steelworks, ItemIds.Steel, 1);
  if (added.accepted !== 1) {
    throw new Error(`Steelworks output slot rejected ${1 - added.accepted} of 1 Steel — capacity drifted between the precondition check and the boundary`);
  }
}

export { Steelworks };
