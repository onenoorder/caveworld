import { Task } from '_tasks/index';
import { IDwarf } from '_entities/dwarfs/index';
import { ConstructBuildingGoal, IGoal } from '_goals/index';
import { IBuilding } from '_entities/buildings/index';

export class ConstructBuildingTask extends Task {
  building: IBuilding;
  waitForMineCompletion: boolean;

  constructor(building: IBuilding, waitForMineCompletion: boolean = false) {
    super();
    this.building = building;
    this.waitForMineCompletion = waitForMineCompletion;
  }

  CreateGoal(dwarf: IDwarf): IGoal {
    return new ConstructBuildingGoal(dwarf, this.building, this.waitForMineCompletion);
  }
}