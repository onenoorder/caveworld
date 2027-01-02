import { MapService } from '_services/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { IBuilding } from '_entities/buildings/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';
import { Mine } from '_buildings/mines/Mine';

export class ConstructBuildingGoal extends CompositeGoal {
  building: IBuilding;
  starting: boolean = true;
  lastBuild: number = 0;
  buildProgress: number = 0;
  target: Vector3;
  // Only the final mine construction task waits here for state 6.
  waitForMineCompletion: boolean;

  constructor(dwarf: IDwarf, building: IBuilding, waitForMineCompletion: boolean = false) {
    super(dwarf, 'Build');
    this.building = building;
    this.target = building.GetRightCorner();
    this.waitForMineCompletion = waitForMineCompletion;
  }

  Activate() {
    super.Activate();

    let from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, this.target)));
    this.completed = false;
  }

  Run(delta: number): Vector3 {
    let returnValue = super.Run(delta);

    if (this.completed && this.dwarf.position.x === this.target.x && this.dwarf.position.y === this.target.y) {
      if (this.buildProgress >= 10 && this.waitForMineCompletion && this.building.isMine) {
        if (!this.building.IsFullyBuilt()) {
          (this.building as Mine).SetConstructionDwarf(this.dwarf);
          this.completed = false;
        }
        return returnValue;
      }

      this.lastBuild += delta;

      if (this.starting && this.lastBuild > 1) {
        this.lastBuild = 0;
        this.buildProgress += 1;
        this.building.Build(1);
      }

      this.completed = this.buildProgress === 10;
      if (this.completed && this.waitForMineCompletion && this.building.isMine && !this.building.IsFullyBuilt()) {
        (this.building as Mine).SetConstructionDwarf(this.dwarf);
        this.completed = false;
      }
    } else if (this.completed) {
      this.Activate();
    }

    return returnValue;
  }
}