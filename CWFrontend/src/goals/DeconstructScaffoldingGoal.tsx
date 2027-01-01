import { Vector3 } from 'three';
import { MapService, InventoryService } from '_services/index';
import { IDwarf } from '_dwarfs/index';
import { IBuilding } from '_buildings/index';
import { CompositeGoal, FollowPathGoal, DeconstructScaffoldGoal, StoreCarriedGoodsGoal } from '_goals/index';
import { Scaffold } from '_entities/Scaffold';
import { IQueue } from '_utilities/Queue';
import { ItemIds } from '_utilities/Enums';
import { SCAFFOLD_REFUND_BAMBOO_PER_CELL } from '_buildings/inventory/ConstructionGoodsConfig';

export class DeconstructScaffoldingGoal extends CompositeGoal {
  building: IBuilding;
  starting: boolean = true;
  scaffolds: IQueue<Scaffold>;

  // CAV-035 (architecture D1): refund accrual state. refundTotal follows
  // the CAV-041 formula SCAFFOLD_REFUND_BAMBOO_PER_CELL per cell (2 per cell;
  // the old /2 rounding is gone — the product is an integer always).
  // scaffoldCount (N) is captured at activation, when the
  // IQueue<Scaffold> is fully drained (the deconstruct task pops last, after
  // all construction tasks). granted advances only by what
  // InventoryService.Give accepts; removalsDone counts completed leaves.
  refundTotal: number = 0;
  scaffoldCount: number = 0;
  granted: number = 0;
  removalsDone: number = 0;

  constructor(dwarf: IDwarf, building: IBuilding, scaffolds: IQueue<Scaffold>) {
    super(dwarf, 'Build');

    this.building = building;
    this.scaffolds = scaffolds;
  }

  Activate() {
    super.Activate();

    let from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    let leaves = 0;
    while (this.scaffolds.Size() > 0) {
      let scaffold = this.scaffolds.Dequeue();
      if (scaffold !== undefined) {
        this.subGoals.Push(new DeconstructScaffoldGoal(this.dwarf, scaffold));
        leaves++;
      }
    }

    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, this.building.GetLeftCorner())));

    // CAV-035 (architecture D1): quota inputs captured at activation — the
    // queue is drained by now, so N is exact (extra ladder-stair scaffolds
    // included) and the cumulative-floor spread totals refundTotal exactly.
    this.scaffoldCount = leaves;
    this.refundTotal = SCAFFOLD_REFUND_BAMBOO_PER_CELL * this.building.width * this.building.height;
    this.completed = false;
  }

  Run(delta: number): Vector3 {
    let returnValue = new Vector3();

    if (this.building.IsBuild()) {
      // CAV-035 (architecture D2): leaf tracking by frame snapshot —
      // CompositeGoal runs exactly one sub-goal per call and pops it when
      // completed, so a DeconstructScaffoldGoal that flips `completed`
      // during super.Run is exactly one finished removal. The Run()
      // !IsBuild() gate is kept unchanged (architecture D2): removal — and
      // with it every accrual and haul event — only happens post-build.
      const executing = this.subGoals.Peek();
      returnValue = super.Run(delta);

      if (executing instanceof StoreCarriedGoodsGoal
        && executing.completed
        && this.subGoals.Size() > 0) {
        let from = this.dwarf.position.clone();
        from.x = Math.floor(from.x);
        from.y = Math.floor(from.y);
        from.z = 0;
        this.subGoals.Push(new FollowPathGoal(
          this.dwarf,
          MapService.Instance.paths.ShortestUnweightedPath(from, this.building.GetLeftCorner())));
      }

      if (executing instanceof DeconstructScaffoldGoal && executing.completed) {
        this.removalsDone++;
        this.GrantRefundDue();
      }

      this.TerminalDrain();
    }

    return returnValue;
  }

  // CAV-035 (architecture D1): the per-leaf grant seam. The refund quota
    // spreads over the leaves via the cumulative floor:
  //   due = floor(removalsDone × refundTotal / N) − granted
  // The spread is exact: total granted equals refundTotal once all leaves
  // are removed (an integer per cell — CAV-041), and a rejected grant
  // self-heals (the
  // owed delta rides the next leaf's due and the terminal drain).
  private GrantRefundDue(): void {
    const due = Math.floor((this.removalsDone * this.refundTotal) / this.scaffoldCount) - this.granted;
    if (due <= 0) {
      return;
    }

    // CAV-035 (architecture D3 / CAV-019 contract): Give is the only writer
    // of carried goods. The rejection itself is the trip trigger (D3) — it
    // covers full hands (room < due) and foreign-kind hands (GiveCarried
    // rejects whole, invariant I3) uniformly.
    const result = InventoryService.Instance.Give(this.dwarf, ItemIds.Bamboo, due);
    this.granted += result.accepted;

    if (result.rejected > 0) {
      // CAV-035 (architecture D2/D3): one StoreCarriedGoodsGoal pushed on
      // top — LIFO runs the trip next and removal resumes automatically when
      // it pops, with no re-planning. The dwarf hauls whatever it holds and
      // returns with empty hands.
      this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
      this.completed = false;
    }
  }

  // CAV-035 (architecture D4): the terminal drain after the last leaf. The
  // goal completes only when the quota is granted AND the hands are empty —
  // until then a haul leg is pushed, which also suppresses the composite's
  // auto-complete. The final haul is therefore structurally inside the job's
  // lifetime: Task.IsCompleted reads goal.completed, and
  // BuildingConstructionJob.IsCompleted() gates on the deconstruct task.
  private TerminalDrain(): void {
    if (this.subGoals.Size() > 0 || this.removalsDone < this.scaffoldCount) {
      return;
    }

    // Degenerate N = 0 (empty queue at activation): no accrual events, quota
    // 0 — only the haul-if-hands-nonempty rule applies.
    if (this.scaffoldCount > 0) {
      const due = this.refundTotal - this.granted;
      if (due > 0) {
        const result = InventoryService.Instance.Give(this.dwarf, ItemIds.Bamboo, due);
        this.granted += result.accepted;
      }
    }

    // Any remaining carried kind rides a final trip (the story's "after the
    // removal the dwarf should haul the goods back when he has some goods in
    // his inventory") — the old silently-dropped remainder is gone.
    if (this.dwarf.carriedCount > 0) {
      this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
      this.completed = false;
    }
  }

  // CAV-035 (architecture D4): the CAV-023 Terminate stock-write is deleted.
  // The refund now flows as carried goods (Give → StoreCarriedGoodsGoal →
  // Deposit), so InventoryService.Add's built-state gate is never touched
  // from here and goods can no longer be teleported into stock — nor
  // silently dropped when every storage is full (they ride the dwarf until
  // capacity appears). A job destroyed mid-removal keeps its accrued goods
  // on the dwarf as an honest residual; the un-granted quota stays embodied
  // in the still-standing scaffolds.
  Terminate(): void {
    super.Terminate();
  }
}