import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';
import { MapService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { FindNearestStorageWithStock } from './GoodsSourceFinder';
import { WithdrawGoodsGoal } from './WithdrawGoodsGoal';

// CAV-023 (architecture D7): the stair builder's fetch trip — walk to the
// nearest storage holding Bamboo, withdraw up to the carry window, walk back
// to the stair start. The condition to fetch lives in CraftStairGoal
// (carrying Bamboo ≥ 1 → no fetch); this goal is the trip itself.
//
// Wait semantics mirror DeliverGoodsGoal (D9/AC-7): no stock anywhere →
// Run polls (via re-activation) until stock appears. A short stock simply
// yields a shorter carry (Withdraw clamps — never a throw).
export class CollectGoodsGoal extends CompositeGoal {
  item: ItemIds;
  qty: number;
  returnTo: Vector3;
  legsPushed: boolean = false;

  constructor(dwarf: IDwarf, item: ItemIds, qty: number, returnTo: Vector3) {
    super(dwarf, 'Haul');

    this.item = item;
    this.qty = qty;
    this.returnTo = returnTo;
  }

  Activate(): void {
    super.Activate();

    const storage = FindNearestStorageWithStock(this.item, this.dwarf.position);
    if (!storage) {
      this.legsPushed = false;
      this.completed = false;
      return;
    }

    this.legsPushed = true;

    // CAV-037: the withdraw leg parks at the storage's door cell — the
    // quantized door-cell convention (the SleepGoal precedent; the path
    // graph holds integer cells only).
    const storageCell = storage.GetDoorPosition();
    storageCell.x = Math.floor(storageCell.x);
    storageCell.y = Math.floor(storageCell.y);
    storageCell.z = 0;
    const returnCell = new Vector3(Math.floor(this.returnTo.x), Math.floor(this.returnTo.y), 0);

    let from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(storageCell, returnCell)));
    this.subGoals.Push(new WithdrawGoodsGoal(this.dwarf, storage, this.item, this.qty, storageCell));
    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, storageCell)));

    this.completed = false;
  }

  Run(delta: number): Vector3 {
    if (!this.legsPushed) {
      this.Activate();
      return new Vector3(0, 0, 0);
    }

    return super.Run(delta);
  }
}
