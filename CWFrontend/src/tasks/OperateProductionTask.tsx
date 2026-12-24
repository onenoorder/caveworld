import { Task } from '_tasks/index';
import { IDwarf } from '_entities/dwarfs/index';
import { OperateProductionGoal, IGoal } from '_goals/index';
import { IBuilding } from '_buildings/index';
import { ProductionRecipe } from '_buildings/inventory/ProductionRecipes';

// CAV-027 (architecture D6/D7): task→goal handoff for the production job —
// the GoodsDeliveryTask contract shape: Work creates and stores the leg's
// goal; IsCompleted/IsActivate read the stored goal. The job owns the
// regeneration policy; the task owns nothing but the handoff.
export class OperateProductionTask extends Task {
  building: IBuilding;
  recipe: ProductionRecipe;

  constructor(building: IBuilding, recipe: ProductionRecipe) {
    super();

    this.building = building;
    this.recipe = recipe;
  }

  CreateGoal(dwarf: IDwarf): IGoal {
    return new OperateProductionGoal(dwarf, this.building, this.recipe);
  }
}
