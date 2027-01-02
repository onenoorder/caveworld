import { Job } from '_jobs/index';
import { GoodsDeliveryTask } from '_tasks/index';
import { IGoal } from '_goals/index';
import { IDwarf } from '_entities/dwarfs/index';
import { IBuilding } from '_buildings/index';
import { BuildingConstructionJob } from './BuildingConstructionJob';
import { GoodsRequirement, CountItem } from '_buildings/inventory/ConstructionGoodsConfig';
import { IInventory } from '_buildings/inventory/IInventory';
import { ItemIds } from '_utilities/Enums';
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
//
// CAV-046 (demand-driven leg hand-out): a leg popped from the stack is IN
// FLIGHT — its goods ride toward this site inside the handed-out
// DeliverGoodsGoal — but the drained stack no longer shows it, which let a
// second dwarf's Work call re-mint the same leg (the reported over-haul:
// both dwarfs haul, staging ends above the requirement and the surplus
// strands). The job therefore keeps a per-item outstanding ledger of
// handed-out legs and every regeneration subtracts staged AND in-flight.
// The live completion signal is goal.completed: a DeliverGoodsGoal
// completes exactly when its deposit lands in staging, so entries are
// reaped at the same instant their goods join the staged counts — demand
// is never double-counted nor dropped. With zero true shortfall Work
// returns null (the BuildingConstructionJob.Work null precedent) instead
// of minting a leg; a leg that completed having delivered less than its
// qty (stock dried mid-leg) re-fires regeneration for the remainder on
// the next Work call (AC-3). Staging counts are re-read live on every
// call — never cached — so ConsumeScaffoldGoods's mid-job staging
// mutation is honored (story context, integration point 4).
export const GOODS_PREP_DWARFS_LIMIT = 2;

// One ledger entry per handed-out leg: the demand it covers plus the goal
// whose completion re-frees that demand.
interface DeliveryLegLedgerEntry {
  itemType: ItemIds;
  qty: number;
  goal: IGoal;
}

class GoodsPrepJob extends Job {
  buildJob: BuildingConstructionJob;
  requirements: GoodsRequirement[];
  staging: IInventory;
  private inFlight: DeliveryLegLedgerEntry[] = [];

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
    this.ReapCompletedLegs();

    if (this.tasks.Size() === 0 && !this.buildJob.AreGoodsStaged()) {
      // Shortfall regeneration (CAV-046: staged + in-flight accounting).
      // Rebuild the legs from the true shortfall and hand out the first
      // one — the job stays open (AC-7). With every remaining demand
      // already in flight the shortfall is empty, nothing is minted, and
      // the dwarf gets null instead of a duplicate leg.
      for (const task of CreateDeliveryTasks(CreateShortfall(this.requirements, this.staging, this.inFlight), this.staging, this.buildJob.building)) {
        this.tasks.Push(task);
      }
    }

    // The leg about to be popped (Peek precedes the base Pop) becomes
    // in-flight the moment its goal is handed to the dwarf's goal stack.
    const handOut = this.tasks.Peek() as GoodsDeliveryTask | undefined;
    const goal = super.Work(dwarf);

    if (goal !== null && handOut) {
      this.inFlight.push({ itemType: handOut.item, qty: handOut.qty, goal: goal });
    }

    return goal;
  }

  IsCompleted(): boolean {
    return this.tasks.Size() === 0 && this.buildJob.AreGoodsStaged();
  }

  // Reap the ledger: an entry's demand counts as in-flight only while its
  // goal is incomplete. Entries are removed the moment their goal completes
  // — the same instant the goods join the staged counts — so a partial
  // delivery (stock dried mid-leg) or a lost leg re-fires regeneration for
  // exactly the still-missing count on the next Work call.
  private ReapCompletedLegs(): void {
    if (this.inFlight.length === 0) {
      return;
    }
    this.inFlight = this.inFlight.filter(entry => !entry.goal.completed);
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

// CAV-046: requirements − staged − in-flight, floored at zero per line item.
// The staged counts are re-read live on every call (never cached), and the
// in-flight demand is the job's own handed-out-leg ledger — goods carried
// toward this site by dwarfs assigned to this job.
function CreateShortfall(requirements: GoodsRequirement[], staging: IInventory, inFlight: DeliveryLegLedgerEntry[]): GoodsRequirement[] {
  const shortfall: GoodsRequirement[] = [];

  for (const requirement of requirements) {
    let outstanding = 0;
    for (const leg of inFlight) {
      if (leg.itemType === requirement.itemType) {
        outstanding += leg.qty;
      }
    }
    const missing = requirement.count - CountItem(staging, requirement.itemType) - outstanding;
    if (missing > 0) {
      shortfall.push({ itemType: requirement.itemType, count: missing });
    }
  }

  return shortfall;
}

export { GoodsPrepJob };
