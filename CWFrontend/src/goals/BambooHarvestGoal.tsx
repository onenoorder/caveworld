import { Vector3 } from 'three';
import type { IDwarf } from '_entities/dwarfs/index';
import type { BambooField } from '_buildings/BambooField';
import { MapService } from '_services/index';
import { CompositeGoal } from './CompositeGoal';
import { FollowPathGoal } from './FollowPathGoal';
import { StoreCarriedGoodsGoal } from './StoreCarriedGoodsGoal';

export class BambooHarvestGoal extends CompositeGoal {
  field: BambooField;
  sectionId: number;
  jobId: number;
  target: Vector3;
  private harvesting: boolean = false;
  private storing: boolean = false;

  constructor(dwarf: IDwarf, field: BambooField, sectionId: number, jobId: number) {
    super(dwarf, 'BambooHarvest');
    this.field = field;
    this.sectionId = sectionId;
    this.jobId = jobId;
    this.target = field.GetHarvestTarget(sectionId);
  }

    Activate(): void {
    super.Activate();

    const from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;
    const path = MapService.Instance.paths.ShortestUnweightedPath(from, this.target);

    // CAV-038: an empty path means the stand cell (or the dwarf's own cell)
    // is disconnected from the walk graph. Pushing no sub-goal completed the
    // FollowPathGoal instantly and the else-branch of Run re-Activated this
    // goal every frame — the livelock. Skip the task instead and release the
    // field's reservations so it can re-plan on its next Tick.
    if (path.length === 0) {
      this.completed = true;
      if (this.field.IsHarvestJobActive(this.jobId))
        this.field.CancelHarvestJob();
      return;
    }

    this.subGoals.Push(new FollowPathGoal(this.dwarf, path));
    this.completed = false;
  }

  Run(delta: number): Vector3 {
    const returnValue = super.Run(delta);
    if (!this.completed)
      return returnValue;

    if (this.harvesting) {
      if (this.field.IsSectionHarvestComplete(this.sectionId) && !this.storing) {
        this.storing = true;
        this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
        this.completed = false;
      } else {
        this.completed = this.storing &&
          this.field.IsSectionHarvestComplete(this.sectionId) &&
          this.dwarf.carriedCount === 0;
      }
    } else if (this.field.IsAbsorbed ||
               !this.field.IsHarvestJobActive(this.jobId) ||
               this.field.MatureSectionCount <= 1) {
      this.completed = true;
    } else if (this.dwarf.position.x === this.target.x &&
               this.dwarf.position.y === this.target.y) {
      this.harvesting = this.field.TryStartHarvest(this.sectionId, this.jobId, this.dwarf);
      if (!this.harvesting && this.field.IsSectionHarvestComplete(this.sectionId))
        this.completed = true;
      else
        this.completed = false;
    } else {
      this.Activate();
    }

    return returnValue;
  }
}
