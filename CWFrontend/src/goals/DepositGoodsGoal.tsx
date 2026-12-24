import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { Goal } from '_goals/index';
import { InventoryService } from '_services/index';
import { IBuilding } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';

// CAV-027 (architecture D7): leaf action goal — one deposit into the
// production building's kind-gated input slots via InventoryService.Deposit
// (the built-state gate holds: the job only exists at state 4). Mirrors
// WithdrawGoodsGoal: complete when the dwarf stands at the door cell and the
// deposit call has been made; the TransferResult is read, never thrown.
//
// A partial accept (input slots nearly full) leaves the remainder carried —
// nothing lost, nothing duplicated (the clamp-to-carried guard inside
// Deposit); the worker's next cycle re-derives from the real stock.
export class DepositGoodsGoal extends Goal {
  target: Vector3;
  building: IBuilding;
  item: ItemIds;
  deposited: number = 0;
  lastAction: number = 0;

  constructor(dwarf: IDwarf, building: IBuilding, item: ItemIds, target: Vector3) {
    super(dwarf, 'Idle', 0);
    this.target = target;
    this.building = building;
    this.item = item;
  }

  GetName(): string {
    return 'Idle';
  }

  Activate(): void {
    super.Activate();
  }

  Run(delta: number): Vector3 {
    const returnValue = super.Run(delta);

    this.lastAction += delta;
    if (this.lastAction > 0.2) {
      this.lastAction = 0;

      // Act once the dwarf stands on the door cell (FollowPathGoal has
      // parked him at `target` on the leg ahead of this goal).
      if (this.dwarf.position.x === this.target.x && this.dwarf.position.y === this.target.y) {
        const result = InventoryService.Instance.Deposit(this.dwarf, this.building, this.dwarf.carriedCount);
        this.deposited = result.moved;
        this.completed = true;
      }
    }

    return returnValue;
  }
}
