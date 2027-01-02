import { Vector3, MeshBasicMaterial, Material } from 'three';
import { TextureService, JobService, InventoryService } from '_services/index';
import { Building } from '_buildings/Building';
import { ProductionJob } from '_jobs/ProductionJob';
import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe, GetSecondsPerDrip, GetStartThreshold,
  MINE_LIFETIME_OUTPUT, MINE_CONSTRUCTION_HOLD_SECONDS,
} from '_buildings/inventory/ProductionRecipes';
import { IDwarf } from '_entities/dwarfs/index';

// CAV-030 (architecture D2/D3): the mine family's production machinery lives
// on this shared base - recipe presence is the productivity gate, so the
// productive mines (CAV-030: Coalmine/Ironmine; CAV-039: the steel mines
// Crystalmine/Mithrilmine) and the inert one (Goldmine, no recipe entry)
// share one code path and a future productive mine is one data entry. The
// concrete subclasses stay name-only.
//
// Registration: when the mine reaches ITS completion state - state 6, the
// last of Build's six construction stages, NOT the factory state 4 - and no
// job is registered yet, EnsureProductionJob constructs the ProductionJob
// and queues it (the Woodworks/TreeForest self-registration precedent).
// Nothing is visible to JobService.Find before completion; the call is
// idempotent and inert mines never register (no recipe, no job).
//
// Processing: the drip model (user decision 2026-12-29) - one Log consumed
// every 30 s, 1 Coal/Iron dripped into the output slots every 10 s (CAV-039's
// steel mines run the same model on their own data: 1 Steel per 30 s, one
// Crystal/Mithril per 15 s), on ONE shared clock: both accumulators advance
// from the same gate-checked delta each Tick, so the per-Log ore rate
// cannot drift, while each boundary keeps its own remainder (sub-tick
// overshoot carries; the two slice sizes never cannibalize each other). The
// clock advances only while the assigned worker stands inside the 1x1
// footprint, the start-threshold latch is engaged, the input holds an
// input item for the next consumption boundary, and the output can accept
// the next drip - any miss freezes both accumulators with progress kept
// (AC-1 pause/resume; elapsed lives on the building, so goal churn and
// sleep preemption never lose progress). There is no frame animation: mine
// texture sets have no numbered frames, the drip's in-slot ore progression
// is the honest simulation.
//
// The completion steps are two exported pure functions (the Woodworks
// ProduceOneLog precedent, split into its drip and log halves), each
// precondition-checked within one Tick call and tripping loudly on any
// shortfall - a silent partial step would mean duplication or loss (AC-3).
// They are gate-free so the invariant suite drives them directly (coverage
// by behavior, never istanbul-ignore).
abstract class Mine extends Building {
  isMine: boolean = true;

  // Null-safe BY DESIGN (architecture D2): mines are the first family where
  // some members are inert through data alone, so null means "this mine does
  // not produce" - never a config error (the Woodworks throws; here null is
  // the inert-mine contract).
  recipe: ProductionRecipe | null;
  dripElapsed: number = 0;
  logElapsed: number = 0;
  // The start-threshold latch (AC-2), readable by the worker goal (D5):
  // engages at 21+ Logs, holds while the input is non-empty (a mid-run dip
  // below the threshold does NOT stop the clock - the last logs would
  // strand in a refilling mine), re-arms only at the threshold again after
  // the input empties.
  productionEngaged: boolean = false;
    lifetimeProduced: number = 0;
  depleted: boolean = false;
  depletedJobRetired: boolean = false;
  // CAV-048: the wall-clock side of the 60 s construction hold (CAV-048) -
  // the builder banks only ~20 s of Build time total, so the last seconds
  // between state 5 and state 6 accrue here only while that builder remains
  // inside the mine's footprint.
  constructionHoldElapsed: number = 0;
  constructionDwarf: IDwarf | null = null;
  private productionJob: ProductionJob | null = null;

  constructor(name: string, position: Vector3) {
    super(name, position, 1, 1, 0.5);

    this.recipe = GetProductionRecipe(name);
  }

  CreateMaterial(): Material {
    return new MeshBasicMaterial({
      map: TextureService.Instance.GetMineConstructionTexture(0),
      depthTest: false,
      transparent: true
    });
  }

    Build(delta: number) {
    this.buildProgress += delta;

    // CAV-048: stages 1-5 only. The final flip to state 6 is hold-gated
    // (MINE_CONSTRUCTION_HOLD_SECONDS of Tick wall clock after the builder's
    // last step) and lives in Tick/CompleteConstruction - the builder banks
    // only ~20 s of Build time total, so Build alone must never complete a
    // mine.
    for (let stage = 1; stage <= 5; stage++) {
      if (this.state < stage && this.buildProgress >= this.buildTotal * (stage / 6)) {
        this.state = stage;
        (this.object.material as MeshBasicMaterial).map =
          TextureService.Instance.GetMineConstructionTexture(stage);
      }
    }
  }

  // CAV-048: the mine's single state-6 completion - texture swap, state flip,
  // and the one-shot hold reset. Only the Tick hold-release gate calls it and
  // that gate requires state < 6, so the one-shot is structural (no flag):
  // once state is 6 the gate can never re-enter. EnsureProductionJob picks
  // the registration up from the same tick.
  private CompleteConstruction(): void {
    this.state = 6;
    this.constructionHoldElapsed = 0;
    (this.object.material as MeshBasicMaterial).map =
      TextureService.Instance.GetMineTexture(this.name);
  }

  // CAV-043: the mine's OWN completion answer — state 6, the last of
  // Build's six construction stages, the same gate EnsureProductionJob
  // uses (the MK-02 precedent: the factory state-4 gate is NOT the mine
  // gate). A mine mid-construction at state 4 answers false, so the panel
  // correctly keeps showing "Under construction".
  IsFullyBuilt(): boolean {
    return this.state === 6;
  }

  SetConstructionDwarf(dwarf: IDwarf): void {
    this.constructionDwarf = dwarf;
  }

  // CAV-030 (architecture D3): idempotent self-registration at the MINE
  // completion state - state 6 / IsBuild(), never the factory's state 4
  // gate. Inert mines (no recipe) never register.
  EnsureProductionJob(): void {
    if (!this.recipe || this.state < 6) {
      return;
    }
    if (this.depletedJobRetired) {
      return;
    }
    if (this.productionJob) {
      return;
    }

    this.productionJob = new ProductionJob(this, this.recipe);
    JobService.Instance.AddJob(this.productionJob);
  }

  Tick(delta: number): void {
    this.EnsureProductionJob();

    // CAV-048: the construction hold's wall-clock half. While the mine is
    // fully staged (IsBuild) but still resting before state 6, the hold
    // accrues from the frame delta and CompleteConstruction fires when the
    // 60 occupied seconds are up - the production job then registers through the SAME
    // EnsureProductionJob call above on the next frame (or later in this
    // one, via the guard's re-entry). state < 6 makes this a no-op after
    // completion; IsBuild() keeps a never-built mine from ever accruing
    // hold time (MK-01's fresh-mine shape stays inert).
    if (this.state < 6 && this.IsBuild() && this.state >= 5) {
      if (this.constructionDwarf && this.IsWorkerInside(this.constructionDwarf.position)) {
        this.constructionHoldElapsed += delta;
        if (this.constructionHoldElapsed >= MINE_CONSTRUCTION_HOLD_SECONDS) {
          this.CompleteConstruction();
          this.EnsureProductionJob();
        }
      }
      return;
    }

    // The inert mines: no recipe, no production state machine at all (AC-8
    // by data - the Tick is a no-op for Goldmine).
    if (!this.recipe) {
      return;
    }

    if (this.depleted) {
      this.TickDepleted();
      return;
    }

    const service = InventoryService.Instance;
    this.UpdateLatch();

    // Main gate - every miss freezes BOTH accumulators with progress kept
    // (AC-1 pause); re-satisfaction resumes without loss.
    if (!this.productionJob || this.productionJob.dwarfs.length === 0) {
      return;
    }
    const worker = this.productionJob.dwarfs[0];
    if (!this.IsWorkerInside(worker.position) || !this.productionEngaged ||
        service.Count(this, this.recipe.inputItem) < 1 ||
        service.CanAccept(this, this.recipe.outputItem, 1) < 1) {
      return;
    }

    // The one shared clock: both boundaries advance from this single
    // gate-checked delta. Each boundary then fires one step at a time with
    // the gate re-checked before each, so a long frame delta can never
    // force a partial write; the remaining slice carries into the next
    // interval (the Woodworks overshoot-carry precedent, per boundary).
    this.dripElapsed += delta;
    this.logElapsed += delta;

    // Drip boundary - 1 ore per drip interval (AC-1's visible 10 s drip).
    while (this.dripElapsed >= GetSecondsPerDrip(this.recipe)) {
      if (this.lifetimeProduced >= MINE_LIFETIME_OUTPUT) {
        this.UpdateDepletion();
        return;
      }
      if (service.Count(this, this.recipe.inputItem) < 1 ||
          service.CanAccept(this, this.recipe.outputItem, 1) < 1) {
        return;
      }
      DripOneOre(this, service);
      this.dripElapsed -= GetSecondsPerDrip(this.recipe);
      if (this.lifetimeProduced >= MINE_LIFETIME_OUTPUT) {
        this.UpdateDepletion();
        return;
      }
    }

    // Log boundary - 1 Log per input interval (30 s; 3 drips per Log by
    // construction - PRD-10 pins the data-level invariant).
    while (this.logElapsed >= this.recipe.secondsPerInput) {
      if (service.Count(this, this.recipe.inputItem) < 1) {
        return;
      }
      ConsumeOneLog(this, service);
      this.logElapsed -= this.recipe.secondsPerInput;
    }

    // A consumption may have emptied the input: refresh the latch so the
    // worker goal's park condition sees the disengagement this same tick.
    this.UpdateLatch();
  }

  // The latch state machine (AC-2): engage at threshold, hold while
  // non-empty, re-arm at threshold after emptying.
  private UpdateLatch(): void {
    const threshold = GetStartThreshold(this.recipe as ProductionRecipe);
    if (!this.productionEngaged) {
      if (InventoryService.Instance.Count(this, (this.recipe as ProductionRecipe).inputItem) >= threshold) {
        this.productionEngaged = true;
      }
      return;
    }

    if (InventoryService.Instance.Count(this, (this.recipe as ProductionRecipe).inputItem) === 0) {
      this.productionEngaged = false;
    }
  }

  private UpdateDepletion(): void {
    if (this.depleted || this.lifetimeProduced < MINE_LIFETIME_OUTPUT) {
      return;
    }

    this.depleted = true;
    (this.object.material as MeshBasicMaterial).map =
      TextureService.Instance.GetMineTexture(this.name + '_depleted');
  }

  private TickDepleted(): void {
    if (this.depletedJobRetired) {
      return;
    }

    const service = InventoryService.Instance;
    const recipe = this.recipe as ProductionRecipe;
    if (service.Count(this, recipe.outputItem) === 0 &&
        service.Count(this, recipe.inputItem) === 0) {
      this.depletedJobRetired = true;
    }
  }

  // The cell-containment test (the EntityService.GetBuildingAt convention;
  // the Woodworks private-helper clone, architecture Open Decision 6): the
  // worker's cell must lie within the footprint.
  private IsWorkerInside(position: Vector3): boolean {
    const cellX = Math.floor(position.x);
    const cellY = Math.floor(position.y);
    return cellX >= Math.floor(this.position.x) &&
      cellX < Math.floor(this.position.x) + this.width &&
      cellY >= Math.floor(this.position.y) &&
      cellY < Math.floor(this.position.y) + this.height;
  }
}

// The drip boundary step (architecture D3): add exactly 1 of the recipe's
// output to the kind-gated output slots. Any shortfall trips loudly - a
// silent partial drip would mean stock duplication or loss (AC-3). Pure
// (no gates) so the invariant suite drives it directly (the ProduceOneLog
// coverage precedent, split into its drip half).
export function DripOneOre(mine: Mine, service: InventoryService): void {
  const recipe = mine.recipe as ProductionRecipe;
  const added = service.Add(mine, recipe.outputItem, 1);
  if (added.accepted !== 1) {
    throw new Error(`${mine.name} dripped without output capacity (accepted ${added.accepted} of 1 ${ItemIds[recipe.outputItem]}) - capacity drifted between the precondition check and the boundary`);
  }
  mine.lifetimeProduced += 1;
}

// The input boundary step (architecture D3): remove exactly 1 of the
// recipe's input items from the input slots. CAV-039: the item identity is
// the recipe's own (Log for the log mines, Steel for the steel mines) - the
// Tick gate counts recipe.inputItem, so the step must consume the same kind.
// Any shortfall trips loudly (AC-3). Pure (no gates) - the log half of the
// ProduceOneLog precedent.
export function ConsumeOneLog(mine: Mine, service: InventoryService): void {
  const recipe = mine.recipe as ProductionRecipe;
  const removed = service.Remove(mine, recipe.inputItem, 1);
  if (removed.removed !== 1) {
    throw new Error(`${mine.name} consumed without a ${ItemIds[recipe.inputItem]} in its input slots (removed ${removed.removed})`);
  }
}

export { Mine };
