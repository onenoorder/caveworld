import { Vector3 } from 'three';
import { Bamboo } from '_buildings/index';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';
import { MapService } from '_services/index';

class BambooHarvestGoal extends CompositeGoal {
  private plant: Bamboo;
  private target: Vector3;
  private harvestId: number | null;

  constructor(dwarf: IDwarf, plant: Bamboo) {
    super(dwarf, 'BambooHarvest');
    this.plant = plant;
    this.target = plant.position.clone().add(new Vector3(plant.width, 0, 0));
    this.harvestId = null;
  }

  Activate(): void {
    super.Activate();
    this.QueuePath();
  }

  Run(delta: number): Vector3 {
    const acceleration = super.Run(delta);

    if (this.subGoals.Size() > 0)
      return acceleration;

    if (this.harvestId !== null) {
      this.completed = this.plant.IsHarvestComplete(this.harvestId);
      return acceleration;
    }

    if (this.plant.fullyGrownTills <= 1) {
      this.completed = true;
      return acceleration;
    }

    if (this.dwarf.position.x !== this.target.x ||
        this.dwarf.position.y !== this.target.y) {
      this.QueuePath();
      return acceleration;
    }

    this.harvestId = this.plant.TryStartHarvest(this.dwarf);
    this.completed = false;
    return acceleration;
  }

  private QueuePath(): void {
    const from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    this.subGoals.Push(new FollowPathGoal(
      this.dwarf,
      MapService.Instance.paths.ShortestUnweightedPath(from, this.target)));
    this.completed = false;
  }
}

export { BambooHarvestGoal };
