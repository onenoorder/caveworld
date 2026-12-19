import { TreeHarvestGoal } from '_goals/TreeHarvestGoal';
import type { IDwarf } from '_entities/dwarfs/index';
import { Task } from '_tasks/Task';
import type { TreeForest } from '_buildings/TreeForest';
import type { IGoal } from '_goals/IGoal';

class TreeHarvestTask extends Task {
  forest: TreeForest;
  sectionId: number;
  jobId: number;

  constructor(forest: TreeForest, sectionId: number, jobId: number) {
    super();
    this.forest = forest;
    this.sectionId = sectionId;
    this.jobId = jobId;
  }

  CreateGoal(dwarf: IDwarf): IGoal {
    return new TreeHarvestGoal(dwarf, this.forest, this.sectionId, this.jobId);
  }
}

export { TreeHarvestTask };
