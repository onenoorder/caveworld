import { Job } from '_jobs/Job';
import { BambooHarvestTask } from '_tasks/BambooHarvestTask';
import type { IDwarf } from '_entities/dwarfs/index';
import type { BambooField } from '_buildings/BambooField';

class BambooHarvestJob extends Job {
  field: BambooField;
  sectionIds: number[];
  id: number;
  private workedDwarfs: Set<IDwarf>;

  constructor(field: BambooField, sectionIds: number[], id: number) {
    super(field.position, field.height, field.width, 'BambooHarvest', 0, sectionIds.length);
    this.field = field;
    this.sectionIds = sectionIds.slice();
    this.id = id;
    this.workedDwarfs = new Set<IDwarf>();
    for (let index = sectionIds.length - 1; index >= 0; index--)
      this.tasks.Push(new BambooHarvestTask(field, sectionIds[index], id));
  }

  CanAssign(dwarf: IDwarf): boolean {
    return !this.IsCompleted() &&
      this.tasks.Size() > 0 &&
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
    return this.field.IsAbsorbed ||
      !this.field.IsHarvestJobActive(this.id) ||
      this.field.MatureSectionCount <= 1 ||
      this.sectionIds.every(sectionId => this.field.IsSectionHarvestComplete(sectionId));
  }
}

export { BambooHarvestJob };
