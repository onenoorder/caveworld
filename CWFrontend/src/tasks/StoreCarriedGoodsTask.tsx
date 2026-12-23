import { IDwarf } from '_entities/dwarfs/index';
import { IGoal, StoreCarriedGoodsGoal } from '_goals/index';
import { Task } from '_tasks/index';

export class StoreCarriedGoodsTask extends Task {
  CreateGoal(dwarf: IDwarf): IGoal {
    return new StoreCarriedGoodsGoal(dwarf);
  }
}
