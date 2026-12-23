import { Vector3 } from 'three';
import { MapService, InventoryService, EntityService } from '_services/index';
import { IDwarf } from '_dwarfs/index';
import { IBuilding } from '_buildings/index';
import { IStorage } from '_buildings/index';
import { CompositeGoal, FollowPathGoal, DeconstructScaffoldGoal } from '_goals/index';
import { Scaffold } from '_entities/Scaffold';
import { IQueue } from '_utilities/Queue';
import { ItemIds } from '_utilities/Enums';

export class DeconstructScaffoldingGoal extends CompositeGoal {
  building: IBuilding;
  starting: boolean = true;
  scaffolds: IQueue<Scaffold>;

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

    while (this.scaffolds.Size() > 0) {
      let scaffold = this.scaffolds.Dequeue();
      if (scaffold !== undefined)
        this.subGoals.Push(new DeconstructScaffoldGoal(this.dwarf, scaffold));
    }

    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, this.building.GetLeftCorner())));
    this.completed = false;
  }

  Run(delta: number): Vector3 {
    let returnValue = new Vector3();

    if (this.building.IsBuild()) {
      returnValue = super.Run(delta);
    }

    return returnValue;
  }

  // CAV-023 (architecture D8): the scaffold refund — the single bounded
  // creation event of the story. When the scaffolding is removed after the
  // building completed (Run only advances while IsBuild()), floor(w×h / 2)
  // Bamboo flows back into storage stock via InventoryService.Add — odd
  // totals round down (15 Bamboo → 7). The nearest-first spread across
  // IStorage buildings reuses the prep legs' storage scan; an unplaceable
  // remainder (all storages full) is dropped and reported by Add — no throw
  // (codebase convention). Terminate is the only reliably-observed completion
  // hook: Work() stops being called once the job completes.
  Terminate(): void {
    const refund = Math.floor(this.building.width * this.building.height / 2);
    if (refund > 0) {
      const buildings: IBuilding[] = EntityService.Instance.buildings;
      let remaining = refund;

      for (const building of buildings) {
        if (remaining <= 0) {
          break;
        }
        const storage = building as IStorage;
        if (!('maxWorkers' in storage && 'workers' in storage)) {
          continue;
        }
        const result = InventoryService.Instance.Add(storage, ItemIds.Bamboo, remaining);
        remaining -= result.accepted;
      }
    }

    super.Terminate();
  }
}
