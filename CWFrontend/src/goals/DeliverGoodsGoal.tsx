import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';
import { MapService } from '_services/index';
import { IBuilding } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';
import { IInventory } from '_buildings/inventory/IInventory';
import { FindNearestStorageWithStock } from './GoodsSourceFinder';
import { WithdrawGoodsGoal } from './WithdrawGoodsGoal';
import { DepositStagedGoal } from './DepositStagedGoal';

// CAV-023 (architecture D5): one delivery leg — carry `qty` of `item` from
// whichever storage currently holds stock to the build site and deposit it
// into the job-owned staging inventory. Pushed in reverse execution order
// (LIFO sub-goal stack, the CompositeGoal convention):
//   DepositStagedGoal (at site) ← FollowPathGoal (storage → site)
//   ← WithdrawGoodsGoal (at storage) ← FollowPathGoal (dwarf → storage)
// so the dwarf walks to the storage first, withdraws, walks to the site,
// deposits.
//
// Wait semantics (D9/AC-7): if NO storage holds stock at activation, the goal
// stays uncompleted and unmutating — Run polls the storages each tick and
// re-activates (selects the storage, pushes the legs) the moment stock
// appears. A dwarf on a waiting leg waits in place; nothing blocks, no timers.
export class DeliverGoodsGoal extends CompositeGoal {
  item: ItemIds;
  qty: number;
  inventory: IInventory;
  site: IBuilding;
  legsPushed: boolean = false;

  constructor(dwarf: IDwarf, item: ItemIds, qty: number, inventory: IInventory, site: IBuilding) {
    super(dwarf, 'Haul');

    this.item = item;
    this.qty = qty;
    this.inventory = inventory;
    this.site = site;
  }

  Activate(): void {
    super.Activate();

    const storage = FindNearestStorageWithStock(this.item, this.dwarf.position);
    if (!storage) {
      // Wait state: Run polls until any storage holds stock (AC-7).
      this.legsPushed = false;
      this.completed = false;
      return;
    }

    this.legsPushed = true;

    // Position the dwarf parks on: the storage's door cell while withdrawing,
    // the site's door cell while depositing (CAV-037 — the haul walk uses the
    // building door, not the footprint corner; the SleepGoal quantization
    // precedent, doors sit on fractional offsets).
    const storageCell = this.DoorCellOf(storage);
    const siteCell = this.DoorCellOf(this.site);

    let from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    // Reverse execution order (LIFO): deposit runs last → pushed first.
    this.subGoals.Push(new DepositStagedGoal(this.dwarf, this.inventory, siteCell));
    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(storageCell, siteCell)));
    this.subGoals.Push(new WithdrawGoodsGoal(this.dwarf, storage, this.item, this.qty, storageCell));
    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, storageCell)));

    this.completed = false;
  }

  // The quantized door cell of a haul endpoint (the OperateProductionGoal
  // DoorCell precedent, generalized to a parameter — both the storage and
  // the site are buildings; the path graph holds integer cells only).
  private DoorCellOf(building: IBuilding): Vector3 {
    const door = building.GetDoorPosition();
    door.x = Math.floor(door.x);
    door.y = Math.floor(door.y);
    door.z = 0;
    return door;
  }

  Run(delta: number): Vector3 {
    if (!this.legsPushed) {
      // Stock wait-poll: re-activate to re-scan the storages; no mutation,
      // no completion while nothing holds stock (AC-7's "waits", not blocks).
      this.Activate();
      return new Vector3(0, 0, 0);
    }

    return super.Run(delta);
  }
}
