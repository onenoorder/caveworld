import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { Goal } from '_goals/index';
import { InventoryService } from '_services/index';
import { IBuilding } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';

// CAV-023 (architecture D5): leaf action goal — one withdrawal at a storage
// (the ConstructScaffoldGoal action-goal pattern). Complete when the dwarf
// stands at the storage and the InventoryService.Withdraw call has been made;
// the TransferResult is read, never thrown.
//
// Withdraw clamps to the dwarf's carry window and to the stock that actually
// existed (CAV-019 seam, composed — never re-tested): a partial stock simply
// yields a smaller carry and the shortage is reported in the result.
export class WithdrawGoodsGoal extends Goal {
  target: Vector3;
  storage: IBuilding;
  item: ItemIds;
  qty: number;
  withdrawn: number = 0;
  lastAction: number = 0;

  constructor(dwarf: IDwarf, storage: IBuilding, item: ItemIds, qty: number, target: Vector3) {
    super(dwarf, 'Idle', 0);
    this.target = target;
    this.storage = storage;
    this.item = item;
    this.qty = qty;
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

      // Act once the dwarf stands on the storage cell (FollowPathGoal has
      // parked him at `target` on the leg ahead of this goal).
      if (this.dwarf.position.x === this.target.x && this.dwarf.position.y === this.target.y) {
        const result = InventoryService.Instance.Withdraw(this.dwarf, this.storage, this.item, this.qty);
        this.withdrawn = result.moved;
        this.completed = true;
      }
    }

    return returnValue;
  }
}
