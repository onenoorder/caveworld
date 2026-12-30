import { Job } from '_jobs/index';
import { OperateProductionTask } from '_tasks/index';
import { IGoal } from '_goals/index';
import { IDwarf } from '_entities/dwarfs/index';
import { IBuilding } from '_buildings/index';
import { ProductionRecipe, PRODUCTION_WORKER_LIMIT } from '_buildings/inventory/ProductionRecipes';

// CAV-027 (architecture D6): one persistent production job per completed
// Woodworks — the building's single employee slot. "One dwarf at a time" is
// dwarfsLimit = PRODUCTION_WORKER_LIMIT through the normal JobService
// dispatch: the assigned dwarf occupies the slot for its lifetime (no
// job-release API by design), so IsFull() hides the job from every other
// dwarf. IsCompleted() is always false — the building is permanent (no
// removal path exists), so the job never leaves the queue. Work regenerates
// an OperateProductionTask whenever the task stack drains (the GoodsPrepJob
// wait/regeneration precedent): every cycle re-derives the worker's next
// phase from live stock, nothing is cached.
//
// No JobIds member: jobs dispatch by shape (the TreeHarvestJob no-enum-id
// precedent). Factory.workers/limit stay dormant — wiring them is a
// follow-up decision, not needed for this story (architecture Open Decision 3).
class ProductionJob extends Job {
  building: IBuilding;
  recipe: ProductionRecipe;

  constructor(building: IBuilding, recipe: ProductionRecipe) {
    super(building.position, building.height, building.width, building.name, 0, PRODUCTION_WORKER_LIMIT);

    this.building = building;
    this.recipe = recipe;
  }

  Work(dwarf: IDwarf): IGoal | null {
    if (this.tasks.Size() === 0) {
      this.tasks.Push(new OperateProductionTask(this.building, this.recipe));
    }

    return super.Work(dwarf);
  }

  // CAV-034 (architecture D2): the OFF assignment gate. JobService.Find
  // already consults CanAssign in its dispatch funnel, so a false here
  // hides the job from every idle dwarf with ZERO queue changes. The job
  // is permanent (IsCompleted stays false below), so toggling back ON
  // re-opens assignment automatically — no re-registration, no event.
  // `?? true` keeps a building without the flag operational (the D1
  // optional-typing contract).
  CanAssign(_dwarf: IDwarf): boolean {
    return this.building.isOperational ?? true;
  }

  // CAV-034 (architecture D4): the release trigger — evaluated LAZILY at
  // every LifeGoal.WhatsNext boundary against the live flag, so a dwarf
  // already mid-step finishes its step normally (the building's Tick clock
  // is untouched by the toggle) and is released only at that boundary. An
  // OFF→ON toggle landing before any boundary flips this back to false and
  // the worker continues seamlessly.
  ShouldRelease(_dwarf: IDwarf): boolean {
    return !(this.building.isOperational ?? true);
  }

    // CAV-032 (depletion): the job is permanent for every still-working
  // building, but a depleted MINE whose haul-out has finished (its slots
  // are empty - the mine's TickDepleted sets depletedJobRetired) is closed
  // for good. Returning true here rides the two existing lifecycle paths:
  // WhatsNext's completed-job cleanup releases the last worker (his next
  // decision hands him to another job) and JobService.Find's completed-job
  // sweep removes the job from the registry; EnsureProductionJob's retired
  // guard blocks re-registration - nobody can work there anymore.
  // Duck-typed read (the GoodsSourceFinder.IsStorage precedent) instead of
  // a Mine import: jobs already import from buildings/inventory and
  // buildings/factories; the Mine module imports this one, so a direct
  // class check would close a cycle at the type level this codebase keeps
  // open by convention.
  IsCompleted(): boolean {
    const mine = this.building as { isMine?: boolean; depletedJobRetired?: boolean };
    return mine.isMine === true && mine.depletedJobRetired === true;
  }
}

export { ProductionJob };
