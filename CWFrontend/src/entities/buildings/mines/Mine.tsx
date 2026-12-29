import { Vector3, MeshBasicMaterial, Material } from 'three';
import { TextureService, JobService, InventoryService } from '_services/index';
import { Building } from '_buildings/Building';
import { ProductionJob } from '_jobs/ProductionJob';
import { ItemIds } from '_utilities/Enums';
import {
  ProductionRecipe, GetProductionRecipe, GetSecondsPerDrip, GetStartThreshold,
  MINE_LIFETIME_OUTPUT,
} from '_buildings/inventory/ProductionRecipes';

// CAV-030 (architecture D2/D3): the mine family's production machinery lives
// on this shared base - recipe presence is the productivity gate, so the
// productive mines (Coalmine/Ironmine) and the inert ones (Goldmine and
// siblings, no recipe entry) share one code path and a future productive
// mine is one data entry. The concrete subclasses stay name-only.
//
// Registration: when the mine reaches ITS completion state - state 6, the
// last of Build's six construction stages, NOT the factory state 4 - and no
// job is registered yet, EnsureProductionJob constructs the ProductionJob
// and queues it (the Woodworks/TreeForest self-registration precedent).
// Nothing is visible to JobService.Find before completion; the call is
// idempotent and inert mines never register (no recipe, no job).
//
// Processing: the drip model (user decision 2026-12-29) - one Log consumed
// every 30 s, 1 Coal/Iron dripped into the output slots every 10 s, on ONE
// shared clock: both accumulators advance from the same gate-checked delta
// each Tick, so the 3-ore-per-Log rate cannot drift, while each boundary
// keeps its own remainder (sub-tick overshoot carries; the two slice sizes
// never cannibalize each other). The clock advances only while the assigned
// worker stands inside the 1x1 footprint, the start-threshold latch is
// engaged, the input holds a Log for the next consumption boundary, and the
// output can accept the next drip - any miss freezes both accumulators with
// progress kept (AC-1 pause/resume; elapsed lives on the building, so goal
// churn and sleep preemption never lose progress). There is no frame
// animation: mine texture sets have no numbered frames, the drip's in-slot
// ore progression is the honest simulation.
//
// The completion steps are two exported pure functions (the Woodworks
// ProduceOneLog precedent, split into its drip and log halves), each
// precondition-checked within one Tick call and tripping loudly on any
// shortfall - a silent partial step would mean duplication or loss (AC-3).
// They are gate-free so the invariant suite drives them directly (coverage
// by behavior, never istanbul-ignore).
//
// CAV-032 (depletion): the mine's life is finite - MINE_LIFETIME_OUTPUT
// dripped items in total, then the mine is depleted. The cap is enforced at
// the drip boundary on a lifetime counter (the output slots only hold 128,
// the worker hauls continuously, so stock alone can never measure 1024);
// the boundary that would cross the cap flips the one-way `depleted` latch
// instead of producing. A depleted mine swaps to its preloaded `_depleted`
// texture and switches to a haul-out-only Tick: the remaining stock is
// hauled to a storage house by the last worker's goal cycle, and once the
// slots are empty the ProductionJob retires through IsCompleted - the
// existing completed-job lifecycle releases the worker, the registry sweep
// removes the job, and EnsureProductionJob's retired guard keeps the mine
// closed for good: nobody can work there anymore.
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
  // CAV-032 (depletion): a mine gives MINE_LIFETIME_OUTPUT items over its
  // whole life and then it is depleted. lifetimeProduced counts completed
  // drips only (a refused drip is no yield); depleted is the one-way latch
  // flipped at the cap - theTick switches to TickDepleted, which swaps the
  // texture to the preloaded `_depleted` variant and, once BOTH slots are
  // empty (the last worker has hauled ore and leftover Logs to a storage
  // house), sets depletedJobRetired. That flag is the job's IsCompleted:
  // the assigned worker is released by the existing WhatsNext completed-job
  // cleanup, JobService.Find sweeps the job from the registry, and
  // EnsureProductionJob never re-registers - nobody can work there anymore.
  lifetimeProduced: number = 0;
  depleted: boolean = false;
  depletedJobRetired: boolean = false;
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

    for (let stage = 1; stage <= 5; stage++) {
      if (this.state < stage && this.buildProgress >= this.buildTotal * (stage / 6)) {
        this.state = stage;
        (this.object.material as MeshBasicMaterial).map =
          TextureService.Instance.GetMineConstructionTexture(stage);
      }
    }

    if (this.state < 6 && this.IsBuild()) {
      this.state = 6;
      (this.object.material as MeshBasicMaterial).map =
        TextureService.Instance.GetMineTexture(this.name);
    }
  }

  // CAV-030 (architecture D3): idempotent self-registration at the MINE
  // completion state - state 6 / IsBuild(), never the factory's state 4
  // gate. Inert mines (no recipe) never register.
    EnsureProductionJob(): void {
    if (!this.recipe || this.state < 6) {
      return;
    }
    // CAV-032: a retired (depleted, drained) mine never re-registers - the
    // closure is permanent, the job object reference is kept precisely so
    // this idempotence check keeps holding after the registry sweep.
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

    // The inert mines: no recipe, no production state machine at all (AC-8
    // by data - the Tick is a no-op for Goldmine and siblings).
    if (!this.recipe) {
      return;
    }

    // CAV-032: past the lifetime cap the production machinery is switched
    // off for good - the depleted Tick only advances the haul-out closure.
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
    // CAV-032: the drip below cannot cross the lifetime cap - when the cap
    // is reached the latch flips and the loop exits without consuming the
    // interval (the mine never gives more than 1024 items in its life).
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

  // CAV-032 (depletion): the one-way latch flip at the lifetime cap. Called
  // from the drip boundary exactly when the cap is reached (and idempotent
  // from TickDepleted's texture arm) - once depleted, production never
  // resumes: the shared clock stops advancing, the latch state is left as
  // it froze, and the texture swaps to the preloaded `_depleted` variant.
  private UpdateDepletion(): void {
    if (this.depleted) {
      return;
    }
    if (this.lifetimeProduced < MINE_LIFETIME_OUTPUT) {
      return;
    }

    this.depleted = true;
    (this.object.material as MeshBasicMaterial).map =
      TextureService.Instance.GetMineTexture(this.name + '_depleted');
  }

  // The depleted Tick: no mining, only the haul-out closure. The last
  // worker (still assigned through his OperateProductionGoal cycle) drains
  // the produced ore and the leftover fuel Logs into a storage house; the
  // moment BOTH slots are empty the job retires (IsCompleted -> the worker
  // is released, the registry sweep removes the job, re-registration is
  // blocked) and nobody can work there anymore.
  private TickDepleted(): void {
    if (!this.depletedJobRetired) {
      this.RetireWhenDrained();
    }
  }

  private RetireWhenDrained(): void {
    const service = InventoryService.Instance;
    const recipe = this.recipe as ProductionRecipe;

    const oreLeft = service.Count(this, recipe.outputItem);
    const logsLeft = service.Count(this, recipe.inputItem);
    if (oreLeft > 0 || logsLeft > 0) {
      // Still draining - keep the texture arm idempotent while the haul-out
      // runs (UpdateDepletion no-ops on an already-depleted mine).
      this.UpdateDepletion();
      return;
    }

    this.depletedJobRetired = true;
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
// output to the kind-gated output slots and count it toward the mine's
// lifetime yield (CAV-032 - the depletion counter sees completed drips
// only). Any shortfall trips loudly - a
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

// The log boundary step (architecture D3): remove exactly 1 Log from the
// input slots. Any shortfall trips loudly (AC-3). Pure (no gates) - the
// log half of the ProduceOneLog precedent.
export function ConsumeOneLog(mine: Mine, service: InventoryService): void {
  const removed = service.Remove(mine, ItemIds.Log, 1);
  if (removed.removed !== 1) {
    throw new Error(`${mine.name} consumed without a Log in its input slots (removed ${removed.removed})`);
  }
}

export { Mine };
