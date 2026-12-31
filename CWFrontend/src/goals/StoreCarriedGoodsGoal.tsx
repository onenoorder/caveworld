import { Vector3 } from 'three';
import type { IDwarf } from '_entities/dwarfs/index';
import type { IBuilding } from '_buildings/index';
import { CompositeGoal } from './CompositeGoal';
import { FollowPathGoal } from './FollowPathGoal';
import { MapService, InventoryService } from '_services/index';
import { FindNearestStorageWithCapacity } from './GoodsSourceFinder';

export class StoreCarriedGoodsGoal extends CompositeGoal {
  private legsPushed: boolean = false;
  private lastAction: number = 0;
  private target: Vector3 | null = null;
  private storage: IBuilding | null = null;

  constructor(dwarf: IDwarf) {
    super(dwarf, 'Haul');
  }

  Activate(): void {
    super.Activate();

    const item = this.dwarf.carriedItem;
    if (item === null || this.dwarf.carriedCount === 0) {
      this.legsPushed = true;
      this.completed = true;
      return;
    }

    this.storage = FindNearestStorageWithCapacity(item, this.dwarf.position);
    if (!this.storage) {
      this.legsPushed = false;
      this.target = null;
      this.completed = false;
      return;
    }

    this.legsPushed = true;
    // CAV-037: the haul walk parks at the storage's door cell, not the
    // footprint corner (the SleepGoal quantization precedent — doors sit on
    // fractional offsets; the path graph holds integer cells only).
    this.target = this.storage.GetDoorPosition();
    this.target.x = Math.floor(this.target.x);
    this.target.y = Math.floor(this.target.y);
    this.target.z = 0;

    const from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    this.subGoals.Push(new FollowPathGoal(
      this.dwarf,
      MapService.Instance.paths.ShortestUnweightedPath(from, this.target)));
    this.completed = false;
  }

  Run(delta: number): Vector3 {
    if (!this.legsPushed) {
      this.Activate();
      return new Vector3(0, 0, 0);
    }

    const returnValue = super.Run(delta);
    if (!this.completed)
      return returnValue;

    if (this.dwarf.carriedItem === null || this.dwarf.carriedCount === 0)
      return returnValue;

    if (!this.target ||
        this.dwarf.position.x !== this.target.x ||
        this.dwarf.position.y !== this.target.y) {
      this.Activate();
      return returnValue;
    }

    this.lastAction += delta;
    if (this.lastAction > 0.2) {
      this.lastAction = 0;
      if (!this.storage)
        throw new Error('Storage goal completed a trip without a selected storage');

      const result = InventoryService.Instance.Deposit(
        this.dwarf,
        this.storage,
        this.dwarf.carriedCount);

      if (result.moved > 0) {
        this.target = null;
        if (this.dwarf.carriedItem === null || this.dwarf.carriedCount === 0) {
          this.completed = true;
        } else {
          this.Activate();
        }
      } else {
        this.Activate();
      }
    } else {
      this.completed = false;
    }

    return returnValue;
  }
}
