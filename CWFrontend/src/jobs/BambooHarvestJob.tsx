import { Bamboo } from '_buildings/index';
import { Job } from '_jobs/index';
import { BambooHarvestTask } from '_tasks/index';
import { IDwarf } from '_entities/dwarfs/index';

class BambooHarvestJob extends Job {
  private plant: Bamboo;
  private workedDwarfs: Set<IDwarf>;

  constructor(plant: Bamboo) {
    super(plant.position, plant.height, plant.width, 'BambooHarvest', 0, 2);
    this.plant = plant;
    this.workedDwarfs = new Set<IDwarf>();
    this.tasks.Push(new BambooHarvestTask(plant));
    this.tasks.Push(new BambooHarvestTask(plant));
  }

  CanAssign(dwarf: IDwarf): boolean {
    return !this.IsCompleted() &&
      !this.workedDwarfs.has(dwarf) &&
      dwarf.carriedItem === null &&
      dwarf.carriedCount === 0;
  }

  Work(dwarf: IDwarf) {
    if (this.workedDwarfs.has(dwarf) || this.tasks.Size() === 0)
      return null;

    this.workedDwarfs.add(dwarf);
    return super.Work(dwarf);
  }

  IsCompleted(): boolean {
    return this.plant.fullyGrownTills <= 1;
  }
}

export { BambooHarvestJob };
