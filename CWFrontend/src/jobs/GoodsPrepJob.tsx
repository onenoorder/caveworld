import { Job } from '_jobs/index';
import { GoodsDeliveryTask } from '_tasks/index';
import { IGoal } from '_goals/index';
import { IDwarf } from '_entities/dwarfs/index';
import { IBuilding } from '_buildings/index';
import { BuildingConstructionJob } from './BuildingConstructionJob';
import { GoodsRequirement, CountItem } from '_buildings/inventory/ConstructionGoodsConfig';
import { IInventory } from '_buildings/inventory/IInventory';
import { DWARF_CARRY_LIMIT } from '_dwarfs/index';

// CAV-023 (architecture D4): one prep job per construction site. Its task
// stack is one GoodsDeliveryTask per carry-leg — for each requirement
// legs = ceil(count / DWARF_CARRY_LIMIT), leg qty = min(limit, remaining) —
// riding the existing JobService dispatch (nearest non-full, non-completed)
// so multiple dwarfs can haul in parallel (GOODS_PREP_DWARFS_LIMIT, tunable).
//
// Self-healing completion (the partial-delivery guard): Withdraw legitimately
// clamps to available stock, so a leg can deliver less than requested when
// stock dries mid-leg. IsCompleted is therefore `tasks empty AND
// buildJob.AreGoodsStaged()`, and Work regenerates shortfall legs (recompute
// requirements − staging counts) when the stack drains short. JobService.Find
// never removes a drained-but-short job, so the wait loop is stable (AC-7:
// the prep job stays open; the build job stays gated until goods land).
export const GOODS_PREP_DWARFS_LIMIT = 2;

class GoodsPrepJob extends Job {
  buildJob: BuildingConstructionJob;
  requirements: GoodsRequirement[];
  staging: IInventory;

  constructor(buildJob: BuildingConstructionJob) {
    super(buildJob.position, buildJob.height, buildJob.width, buildJob.name, 0, GOODS_PREP_DWARFS_LIMIT);

    this.buildJob = buildJob;
    this.requirements = buildJob.requirements;
    this.staging = buildJob.staging;

    for (const task of CreateDeliveryTasks(this.requirements, this.staging, buildJob.building)) {
      this.tasks.Push(task);
    }
  }

  Work(dwarf: IDwarf): IGoal | null {
    if (this.tasks.Size() === 0 && !this.buildJob.AreGoodsStaged()) {
      // Shortfall regeneration: staging holds less than required but the leg
      // stack drained (partial deliveries). Rebuild the legs from the
      // shortfall and hand out the first one — the job stays open (AC-7).
      for (const task of CreateDeliveryTasks(CreateShortfall(this.requirements, this.staging), this.staging, this.buildJob.building)) {
        this.tasks.Push(task);
      }
    }

    return super.Work(dwarf);
  }

  IsCompleted(): boolean {
    return this.tasks.Size() === 0 && this.buildJob.AreGoodsStaged();
  }
}

// One delivery task per carry-leg, sized to the CAV-019 carry window.
function CreateDeliveryTasks(requirements: GoodsRequirement[], staging: IInventory, site: IBuilding): GoodsDeliveryTask[] {
  const tasks: GoodsDeliveryTask[] = [];

  for (const requirement of requirements) {
    let remaining = requirement.count;
    while (remaining > 0) {
      const legQty = Math.min(DWARF_CARRY_LIMIT, remaining);
      tasks.push(new GoodsDeliveryTask(requirement.itemType, legQty, staging, site));
      remaining -= legQty;
    }
  }

  return tasks;
}

// requirements − currently staged counts, floored at zero per line item.
function CreateShortfall(requirements: GoodsRequirement[], staging: IInventory): GoodsRequirement[] {
  const shortfall: GoodsRequirement[] = [];

  for (const requirement of requirements) {
    const missing = requirement.count - CountItem(staging, requirement.itemType);
    if (missing > 0) {
      shortfall.push({ itemType: requirement.itemType, count: missing });
    }
  }

  return shortfall;
}

export { GoodsPrepJob };
