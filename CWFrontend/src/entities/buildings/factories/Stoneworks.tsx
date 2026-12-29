import { MeshBasicMaterial, Vector3 } from 'three';
import { Factory } from './Factory';
import { JobService, InventoryService, TextureService } from '_services/index';
import { ProductionJob } from '_jobs/ProductionJob';
import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe,
  SECONDS_PER_STONE, BRICKS_PER_STONE,
} from '_buildings/inventory/ProductionRecipes';

// CAV-028 (architecture D2): the Stoneworks is the second working production
// building — the landed Woodworks clone with stone parameters (the data-only
// generalization path CAV-027's recipe framework anticipated; Factory/
// IFactory stay untouched, the no-generalization scope holds). The concrete
// class owns two things in its Tick:
//
// Registration: when the building reaches state 4 and no job is registered
// yet, EnsureProductionJob constructs the ProductionJob and queues it (the
// TreeForest.EnsureHarvestJob self-registration precedent). Nothing is
// visible to JobService.Find before state 4; the call is idempotent.
//
// Processing: recipe-driven — 45 s per input Stone (delta-accumulated, the
// SleepGoal/TickHarvest precedent — no wall-clock), producing BRICKS_PER_STONE
// Brick per stone into the kind-gated output slots, advanced ONLY while the
// assigned worker stands inside the footprint (the position gate: exit
// pauses, re-entry resumes — AC-4 with no extra state; elapsed lives on the
// building, so goal churn, sleep preemption, and phase resets never lose
// mid-stone progress).
//
// The completion pair Remove(Stone, 1) + Add(Brick, 1) is precondition-checked
// inside one Tick call (single-threaded; no goal interleaves mid-Tick) and
// trips loudly on any shortfall — a partial production would mean duplication
// or loss (AC-5; the ProduceOneLog loud-failure precedent). The stone stays
// visible in its input slot until its brick lands — honest simulation, no
// hidden work-in-progress (the render doc's "honest WIP" rule). The helper
// below is the single completion point, kept pure (no gates) so the AC-5
// invariant is directly testable (TC-W4/TC-W7) without forcing the
// eligibility gates to fail — coverage by behavior, never istanbul-ignore.
class Stoneworks extends Factory {
  // The recipe resolved once at construction (name is immutable per building).
  recipe: ProductionRecipe;
  processingElapsed: number = 0;
  processingFrame: number = 3;
  processingFrameElapsed: number = 0;
  private productionJob: ProductionJob | null = null;

  constructor(position: Vector3) {
    super('Stoneworks', position, 3, 5, 1, 16);

    const recipe = GetProductionRecipe(this.name);
    if (!recipe) {
      throw new Error(`No production recipe configured for ${this.name}`);
    }
    this.recipe = recipe;
  }

  // CAV-028 (architecture D2): idempotent self-registration at completion —
  // the Woodworks precedent verbatim, one worker (AC-3).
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
    // the input holds at least one stone, and the output can accept the next
    // stone's brick. Elapsed freezes whenever any of these break (AC-4 pause).
    const worker = this.productionJob.dwarfs[0];
    const service = InventoryService.Instance;
    if (!this.IsWorkerInside(worker.position) ||
        service.Count(this, ItemIds.Stone) < 1 ||
        service.CanAccept(this, ItemIds.Brick, BRICKS_PER_STONE) < BRICKS_PER_STONE) {
      this.AdvanceProcessingFrame(delta, false);
      return;
    }

    this.AdvanceProcessingFrame(delta, true);
    this.processingElapsed += delta;
    if (this.processingElapsed < SECONDS_PER_STONE) {
      return;
    }

    // Stone boundary — the atomic completion pair, precondition-checked
    // (AC-5). Sub-tick overshoot carries into the next stone.
    ProduceOneStone(this, service);
    this.processingElapsed -= SECONDS_PER_STONE;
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

// The stone boundary completion pair (architecture D2): remove exactly 1
// Stone from the input slots, add exactly BRICKS_PER_STONE Brick to the
// kind-gated output slots. Every shortfall trips loudly — a silent partial
// production would mean stock duplication or loss (AC-5). Extracted as a pure
// function of (building, service) so the invariant suite drives it directly.
export function ProduceOneStone(stoneworks: Stoneworks, service: InventoryService): void {
  const removed = service.Remove(stoneworks, ItemIds.Stone, 1);
  if (removed.removed !== 1) {
    throw new Error(`Stoneworks produced without a Stone in its input slots (removed ${removed.removed})`);
  }

  const added = service.Add(stoneworks, ItemIds.Brick, BRICKS_PER_STONE);
  if (added.accepted !== BRICKS_PER_STONE) {
    throw new Error(`Stoneworks output slots rejected ${BRICKS_PER_STONE - added.accepted} of ${BRICKS_PER_STONE} Brick — capacity drifted between the precondition check and the boundary`);
  }
}

export { Stoneworks };
