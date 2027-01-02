import { JobService } from '_services/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, IdleGoal, SleepGoal } from '_goals/index';

export class LifeGoal extends CompositeGoal {
  target: Vector3;

  constructor(dwarf: IDwarf) {
    super(dwarf, 'Life');
    this.target = this.dwarf.position;
  }

  GetGoalPath(): string {
    const activeGoal = this.subGoals.Peek();
    if (!activeGoal) return this.name;

    return activeGoal instanceof CompositeGoal
      ? activeGoal.GetGoalPath()
      : activeGoal.GetName();
  }

    WhatsNext() {
    if (this.dwarf.job !== null && this.dwarf.job?.IsCompleted())
      this.dwarf.job = null;

    // CAV-034 (architecture D4): the boundary release — evaluated before
    // the tiredness check, so a finishing dwarf under a toggle-off is
    // detached FIRST and then proceeds through the normal tiredness /
    // Find / Idle flow. Lazy by construction: a dwarf mid-step only
    // reaches this line at its next goal-composite boundary, which is
    // exactly the "finish the current task, then leave" contract (AC5).
    // The verdict is read defensively (`?.` — the `job?.IsCompleted()`
    // shape above): an IJob implementation from before the seam (or a
    // minimal double) carries no member, which is falsy → no release —
    // every pre-existing job stays byte-identical, and the CAV-026
    // slot-reservation design is untouched on every other path (including
    // the tired sleep hold, where WhatsNext is not re-entered at all
    // while the SleepGoal occupies the stack).
    if (this.dwarf.job !== null && this.dwarf.job.ShouldRelease?.(this.dwarf)) {
      this.dwarf.job.Release(this.dwarf);
      this.dwarf.job = null;
    }

    // CAV-026 (architecture D5): tiredness preempts both job acquisition and
    // continuation, after the completed-job cleanup above. Tiredness is only
    // evaluated at this decision point — a mid-task dwarf finishes its
    // current task step first (AC 6). While the SleepGoal occupies the stack,
    // WhatsNext is not re-entered; the job stays assigned (slot reserved —
    // there is no job-release API by design) and the dwarf resumes it or
    // picks a new one on the first WhatsNext after wake.
    if (this.dwarf.tired && this.dwarf.home !== null) {
      this.subGoals.Push(new SleepGoal(this.dwarf));
      return;
    }

    if (!this.dwarf.job) {
      this.dwarf.job = JobService.Instance.Find(this.dwarf);
      if (this.dwarf.job !== null) {
        this.dwarf.job.AddDwarf(this.dwarf);
      }
    }

    if (!this.dwarf.job) {
      this.subGoals.Push(new IdleGoal(this.dwarf));
    } else {
      let goal = this.dwarf.job.Work(this.dwarf);
      if (goal !== null) {
        this.subGoals.Push(goal);
      }
    }
  }

  Activate() {
    super.Activate();
    this.WhatsNext();
  }

  Run(delta: number): Vector3 {
    let returnValue = super.Run(delta);

    if (this.completed) {
      this.WhatsNext();
      this.completed = false;
    }

    return returnValue;
  }
}