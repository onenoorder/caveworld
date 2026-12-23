import { Task } from '_tasks/index';
import { IDwarf } from '_entities/dwarfs/index';
import { DeliverGoodsGoal, IGoal } from '_goals/index';
import { IBuilding } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';
import { IInventory } from '_buildings/inventory/IInventory';

// CAV-023 (architecture D4): one carry-leg of the goods-prep job — a plain
// task in the Job base-class shape: Work creates and stores the leg's
// DeliverGoodsGoal; IsCompleted/IsActivate read the stored goal (the Task
// contract). One task per carry-leg (qty ≤ DWARF_CARRY_LIMIT) — the job owns
// the leg math, the task owns nothing but the goal handoff.
export class GoodsDeliveryTask extends Task {
  item: ItemIds;
  qty: number;
  inventory: IInventory;
  site: IBuilding;

  constructor(item: ItemIds, qty: number, inventory: IInventory, site: IBuilding) {
    super();

    this.item = item;
    this.qty = qty;
    this.inventory = inventory;
    this.site = site;
  }

  CreateGoal(dwarf: IDwarf): IGoal {
    return new DeliverGoodsGoal(dwarf, this.item, this.qty, this.inventory, this.site);
  }
}
