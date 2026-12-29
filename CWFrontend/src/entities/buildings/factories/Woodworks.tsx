import { MeshBasicMaterial, Vector3 } from 'three';
import { Factory } from './Factory';
import { JobService, InventoryService, TextureService } from '_services/index';
import { ProductionJob } from '_jobs/ProductionJob';
import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe,
  SECONDS_PER_LOG, PLANKS_PER_LOG,
} from '_buildings/inventory/ProductionRecipes';

// CAV-027 (architecture D5): the Woodworks is the first working production
// building. The concrete class — Factory/IFactory stay untouched, honoring
// the no-generalization scope — owns two things in its Tick:
//
// Registration: when the building reaches state 4 and no job is registered
// yet, EnsureProductionJob constructs the ProductionJob and queues it (the
// TreeForest.EnsureHarvestJob self-registration precedent). Nothing is
// visible to JobService.Find before state 4; the call is idempotent.
//
// Processing: recipe-driven — 30 s per input Log (delta-accumulated, the
// SleepGoal/TickHarvest precedent — no wall-clock), producing PLANKS_PER_LOG
// Planks per log into the kind-gated output slots, advanced ONLY while the
// assigned worker stands inside the footprint (the position gate: exit
// pauses, re-entry resumes — AC-3 with no extra state; elapsed lives on the
// building, so goal churn, sleep preemption, and phase resets never lose
// mid-log progress).
//
// The completion pair Remove(Log, 1) + Add(Planks, 4) is precondition-checked
// inside one Tick call (single-threaded; no goal interleaves mid-Tick) and
// trips loudly on any shortfall — a partial production would mean duplication
// or loss (AC-2; the ApplyStartingGoods loud-failure precedent). The helper
// below is the single completion point, kept pure (no gates) so the AC-2
// invariant is directly testable (TC-W7/TC-W7b) without forcing the
// eligibility gates to fail — coverage by behavior, never istanbul-ignore.
class Woodworks extends Factory {
  // The recipe resolved once at construction (name is immutable per building).
  recipe: ProductionRecipe;
  processingElapsed: number = 0;
  processingFrame: number = 3;
  processingFrameElapsed: number = 0;
  private productionJob: ProductionJob | null = null;

  constructor(position: Vector3) {
    super('Woodworks', position, 3, 5, 1, 16);

    const recipe = GetProductionRecipe(this.name);
    if (!recipe) {
      throw new Error(`No production recipe configured for ${this.name}`);
    }
    this.recipe = recipe;
  }

  // CAV-027 (architecture D5/D6): idempotent self-registration at completion.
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

    // Precondition gate — a worker is assigned, stands inside the footprint,
    // the input holds at least one log, and the output can accept the next
    // log's planks. Elapsed freezes whenever any of these break (AC-3 pause).
    const worker = this.productionJob.dwarfs[0];
    const service = InventoryService.Instance;
    if (!this.IsWorkerInside(worker.position) ||
        service.Count(this, ItemIds.Log) < 1 ||
        service.CanAccept(this, ItemIds.Planks, PLANKS_PER_LOG) < PLANKS_PER_LOG) {
      this.AdvanceProcessingFrame(delta, false);
      return;
    }

    this.AdvanceProcessingFrame(delta, true);
    this.processingElapsed += delta;
    if (this.processingElapsed < SECONDS_PER_LOG) {
      return;
    }

    // Log boundary — the atomic completion pair, precondition-checked (AC-2).
    // Sub-tick overshoot carries into the next log.
    ProduceOneLog(this, service);
    this.processingElapsed -= SECONDS_PER_LOG;
    this.processingFrameElapsed = 0;
    this.SetProcessingFrame(3);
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

// The log boundary completion pair (architecture D5): remove exactly 1 Log
// from the input slots, add exactly PLANKS_PER_LOG Planks to the kind-gated
// output slots. Every shortfall trips loudly — a silent partial production
// would mean stock duplication or loss (AC-2). Extracted as a pure function
// of (building, service) so the invariant suite drives it directly.
export function ProduceOneLog(woodworks: Woodworks, service: InventoryService): void {
  const removed = service.Remove(woodworks, ItemIds.Log, 1);
  if (removed.removed !== 1) {
    throw new Error(`Woodworks produced without a Log in its input slots (removed ${removed.removed})`);
  }

  const added = service.Add(woodworks, ItemIds.Planks, PLANKS_PER_LOG);
  if (added.accepted !== PLANKS_PER_LOG) {
    throw new Error(`Woodworks output slots rejected ${PLANKS_PER_LOG - added.accepted} of ${PLANKS_PER_LOG} Planks — capacity drifted between the precondition check and the boundary`);
  }
}

export { Woodworks };
