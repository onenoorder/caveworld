import { Job } from '_jobs/Job';
import { TreeHarvestTask } from '_tasks/TreeHarvestTask';
import type { IDwarf } from '_entities/dwarfs/index';
import type { TreeForest } from '_buildings/TreeForest';

class TreeHarvestJob extends Job {
  forest: TreeForest;
  sectionIds: number[];
  id: number;
  private workedDwarfs: Set<IDwarf>;

  constructor(forest: TreeForest, sectionIds: number[], id: number) {
    super(forest.position, forest.height, forest.width, 'TreeHarvest', 0, sectionIds.length);
    this.forest = forest;
    this.sectionIds = sectionIds.slice();
    this.id = id;
    this.workedDwarfs = new Set<IDwarf>();
    for (let index = sectionIds.length - 1; index >= 0; index--)
      this.tasks.Push(new TreeHarvestTask(forest, sectionIds[index], id));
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
    return this.forest.IsAbsorbed ||
      !this.forest.IsHarvestJobActive(this.id) ||
      this.forest.MatureSectionCount <= 1 ||
      this.sectionIds.every(sectionId => this.forest.IsSectionHarvestComplete(sectionId));
  }
}

export { TreeHarvestJob };
