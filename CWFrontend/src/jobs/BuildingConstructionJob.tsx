import { ConstructScaffoldTask, ConstructBuildingTask, DeconstructScaffoldTask } from '_tasks/index';
import { IBuilding } from '_entities/index';
import { Job } from '_jobs/index';
import { IDwarf } from '_entities/dwarfs';
import { IGoal } from '_goals/index';

class BuildingConstructionJob extends Job {
  building: IBuilding;
  constructScaffoldTask?: ConstructScaffoldTask;
  deconstructScaffoldTask?: DeconstructScaffoldTask;
  isMine: boolean;
  
  constructor(building: IBuilding) {
    super(building.position, building.height, building.width, building.name, 0, (building.height * building.width) / 2);

    this.building = building;
    this.isMine = building.isMine === true;

    let deconstructScaffoldTask: DeconstructScaffoldTask | undefined;
    if (!this.isMine) {
      deconstructScaffoldTask = new DeconstructScaffoldTask(this.building);
      this.deconstructScaffoldTask = deconstructScaffoldTask;
      this.tasks.Push(deconstructScaffoldTask);
    }

    for (let count = 0; count <= building.height * building.width; count++) {
      this.tasks.Push(new ConstructBuildingTask(this.building));
    }

    if (deconstructScaffoldTask) {
      this.constructScaffoldTask = new ConstructScaffoldTask(this.building, deconstructScaffoldTask);
      this.tasks.Push(this.constructScaffoldTask);
    }
  }

  Work(dwarf: IDwarf): IGoal | null {
    if (this.isMine)
      return super.Work(dwarf);

    if (this.constructScaffoldTask?.IsCompleted()) {
      return super.Work(dwarf);
    } else if (!this.constructScaffoldTask?.IsActivate()) {
      return super.Work(dwarf);
    }

    return null;
  }

  IsCompleted(): boolean {
    if (this.isMine)
      return super.IsCompleted();
    return this.deconstructScaffoldTask?.IsCompleted() === true;
  }

  IsFull(): boolean {
    if (this.isMine)
      return super.IsFull();
    return this.constructScaffoldTask?.IsActivate() === true
      || this.deconstructScaffoldTask?.IsActivate() === true
      || super.IsFull();
  }
}

export { BuildingConstructionJob };