import { BambooHarvestGoal } from '_goals/BambooHarvestGoal';
import type { IDwarf } from '_entities/dwarfs/index';
import { Task } from '_tasks/Task';
import type { BambooField } from '_buildings/BambooField';
import type { IGoal } from '_goals/IGoal';

class BambooHarvestTask extends Task {
  field: BambooField;
  sectionId: number;
  jobId: number;

  constructor(field: BambooField, sectionId: number, jobId: number) {
    super();
    this.field = field;
    this.sectionId = sectionId;
    this.jobId = jobId;
  }

  CreateGoal(dwarf: IDwarf): IGoal {
    return new BambooHarvestGoal(dwarf, this.field, this.sectionId, this.jobId);
  }
}

export { BambooHarvestTask };
