import { Bamboo } from '_buildings/index';
import { BambooHarvestGoal, IGoal } from '_goals/index';
import { IDwarf } from '_entities/dwarfs/index';
import { Task } from '_tasks/index';

class BambooHarvestTask extends Task {
  private plant: Bamboo;

  constructor(plant: Bamboo) {
    super();
    this.plant = plant;
  }

  CreateGoal(dwarf: IDwarf): IGoal {
    return new BambooHarvestGoal(dwarf, this.plant);
  }
}

export { BambooHarvestTask };
