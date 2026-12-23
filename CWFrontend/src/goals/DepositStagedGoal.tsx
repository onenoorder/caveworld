import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { Goal } from '_goals/index';
import { InventoryService } from '_services/index';
import { IInventory } from '_buildings/inventory/IInventory';

// CAV-023 (architecture D5): leaf action goal — one deposit at the site into
// the build job's staging inventory via InventoryService.DepositToInventory
// (the reserved site-delivery op; the CAV-022 built-state gate is never
// touched — staging is a plain IInventory, not an IBuilding). Complete when
// the dwarf stands at the target position and the deposit call has been made;
// the TransferResult is read, never thrown.
//
// A partial accept (staging nearly full — over-delivery edge, architecture
// edge table) leaves the remainder carried: no loss, no duplication.
export class DepositStagedGoal extends Goal {
  target: Vector3;
  inventory: IInventory;
  deposited: number = 0;
  lastAction: number = 0;

  constructor(dwarf: IDwarf, inventory: IInventory, target: Vector3) {
    super(dwarf, 'Idle', 0);
    this.target = target;
    this.inventory = inventory;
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

      if (this.dwarf.position.x === this.target.x && this.dwarf.position.y === this.target.y) {
        const result = InventoryService.Instance.DepositToInventory(this.dwarf, this.inventory, this.dwarf.carriedCount);
        this.deposited = result.moved;
        this.completed = true;
      }
    }

    return returnValue;
  }
}
