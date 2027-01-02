import { ConstructScaffoldTask, ConstructBuildingTask, DeconstructScaffoldTask } from '_tasks/index';
import { IBuilding } from '_entities/index';
import { Job } from '_jobs/index';
import { IDwarf } from '_entities/dwarfs';
import { IGoal } from '_goals/index';
import { ItemIds } from '_utilities/Enums';
import { Inventory } from '_buildings/inventory/Inventory';
import { IInventory } from '_buildings/inventory/IInventory';
import { GetBuildingGoodsRequirements, GoodsRequirement, StagingSlotCount, CountItem, SCAFFOLD_BAMBOO_PER_CELL } from '_buildings/inventory/ConstructionGoodsConfig';

class BuildingConstructionJob extends Job {
  building: IBuilding;
  constructScaffoldTask?: ConstructScaffoldTask;
  deconstructScaffoldTask?: DeconstructScaffoldTask;
  constructBuildingTasks: ConstructBuildingTask[] = [];
  isMine: boolean;

  // CAV-023 (architecture D2): the goods surface of this story. Requirements
      // CAV-041: the scaffolding Bamboo rate (SCAFFOLD_BAMBOO_PER_CELL = 4 per
  // cell; the deconstruct refund is 2 per cell) lives in ConstructionGoodsConfig.
  // Requirements computed once in the ctor from (name, width, height); staging is a
  // plain Inventory domain object owned by the job (NOT the building — the
  // CAV-022 built-state gate on InventoryService.Add is never widened; the
  // only writer is DepositToInventory). Unconfigured types (mines, MainHouse)
  // resolve to zero requirements → the gate below is vacuously open and the
  // job behaves exactly as before this story.
  requirements: GoodsRequirement[];
  staging: IInventory;
  scaffoldGoodsConsumed: boolean = false;

  constructor(building: IBuilding) {
    super(building.position, building.height, building.width, building.name, 0, (building.height * building.width) / 2);

    this.building = building;
    this.isMine = building.isMine === true;

    this.requirements = GetBuildingGoodsRequirements(building.name, building.width, building.height);
    this.staging = new Inventory(StagingSlotCount(this.requirements));

    let deconstructScaffoldTask: DeconstructScaffoldTask | undefined;
    if (!this.isMine) {
      deconstructScaffoldTask = new DeconstructScaffoldTask(this.building);
      this.deconstructScaffoldTask = deconstructScaffoldTask;
      this.tasks.Push(deconstructScaffoldTask);
    }

    for (let count = 0; count <= building.height * building.width; count++) {
      const task = new ConstructBuildingTask(
        this.building,
        this.isMine && count === building.height * building.width
      );
      this.constructBuildingTasks.push(task);
      this.tasks.Push(task);
    }

    if (deconstructScaffoldTask) {
      this.constructScaffoldTask = new ConstructScaffoldTask(this.building, deconstructScaffoldTask);
      this.tasks.Push(this.constructScaffoldTask);
    }
  }

  // CAV-023 (architecture D6): the gate reads the job-owned staging. True
  // when every requirement line is fully staged (vacuously true for
  // zero-requirement jobs). Once scaffolding is built, its Bamboo is consumed,
  // so only the remaining tier materials are required.
  AreGoodsStaged(): boolean {
    for (const requirement of this.requirements) {
            const scaffoldBamboo = this.scaffoldGoodsConsumed && requirement.itemType === ItemIds.Bamboo
        ? SCAFFOLD_BAMBOO_PER_CELL * this.building.width * this.building.height
        : 0;
      if (CountItem(this.staging, requirement.itemType) < requirement.count - scaffoldBamboo) {
        return false;
      }
    }
    return true;
  }

  // CAV-023 (architecture D8): scaffold consumption — a one-shot at the
  // scaffold→construct phase transition: exactly the scaffolding Bamboo rate
  // leaves staging (it becomes embodied in the placed scaffolding; the rate
  // is SCAFFOLD_BAMBOO_PER_CELL per cell, CAV-041); the tier
  // materials — including the tier's own Bamboo — stay for construction. The
  // transition is observed where the phase is already observed (the Work
  // override); the flag makes it fire exactly once even across repeated Work
  // calls. Zero-requirement jobs no-op (qty 0 → Remove no-op).
  ConsumeScaffoldGoods(): void {
    if (this.scaffoldGoodsConsumed)
      return;

    this.scaffoldGoodsConsumed = true;

    const bamboo = this.requirements.find(requirement => requirement.itemType === ItemIds.Bamboo);
    if (!bamboo || bamboo.count <= 0)
      return;

    this.staging.Remove(ItemIds.Bamboo, SCAFFOLD_BAMBOO_PER_CELL * this.building.width * this.building.height);
  }

  Work(dwarf: IDwarf): IGoal | null {
    const deconstructionGoal = this.deconstructScaffoldTask?.goal;
    if (deconstructionGoal && deconstructionGoal.dwarf !== dwarf) {
      return null;
    }

    // CAV-023 (architecture D6): defense-in-depth — while goods are missing
    // no Work call can hand out a construction goal. IsFull() (below) already
    // makes the job invisible to JobService.Find, so a dispatched dwarf never
    // holds this job unstaged; this null guards any future dispatch path.
    if (!this.AreGoodsStaged())
      return null;

    if (this.isMine)
      return super.Work(dwarf);

    if (this.constructScaffoldTask?.IsCompleted()) {
      this.ConsumeScaffoldGoods();
      if (this.tasks.Peek() === this.deconstructScaffoldTask
        && this.constructBuildingTasks.some(task => !task.IsCompleted())) {
        return null;
      }
      if (this.tasks.Peek() === this.deconstructScaffoldTask) {
        this.AssignDeconstructionWorker(dwarf);
      }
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
    // CAV-023 (architecture D6): IsFull-primary gating — while goods are
    // missing the job is invisible to JobService.Find (no dwarf stranded;
    // free dwarfs see the prep job instead). The last deposit flips this
    // false and dispatch finds the build job.
    if (!this.AreGoodsStaged())
      return true;

    if (this.isMine)
      return super.IsFull();
    const deconstructionPending = this.constructScaffoldTask?.IsCompleted() === true
      && this.deconstructScaffoldTask !== undefined
      && (this.tasks.Peek() === this.deconstructScaffoldTask || this.deconstructScaffoldTask.goal !== null);
    return this.constructScaffoldTask?.IsActivate() === true
      || deconstructionPending
      || this.deconstructScaffoldTask?.IsActivate() === true
      || super.IsFull();
  }

  private AssignDeconstructionWorker(dwarf: IDwarf): void {
    this.dwarfsLimit = 1;

    for (const assignedDwarf of this.dwarfs.slice()) {
      if (assignedDwarf === dwarf) {
        continue;
      }

      this.Release(assignedDwarf);
      if (assignedDwarf.job === this) {
        assignedDwarf.job = null;
      }
    }

    if (!this.dwarfs.includes(dwarf)) {
      this.AddDwarf(dwarf);
    }
    dwarf.job = this;
  }
}

export { BuildingConstructionJob };
