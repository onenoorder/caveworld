import { MapService } from '_services/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { SLEEP_DURATION } from '_dwarfs/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';

// CAV-026 (architecture D4): the sleep cycle as a two-phase composite —
// FollowPathGoal walk to the home door (the established long-range
// primitive; an empty path completes immediately, so an unreachable door
// degrades to sleeping in place), then a timed in-place hold that ends with
// dwarf.Wake(). The hold's elapsed time is goal-internal transient state —
// the serializable surface stays awakeTime/tired on the dwarf.
//
// D7 naming: the composite reports 'Idle'/0 while holding (CompositeGoal
// falls back to its own name once the walk drains). A 'Sleep' name has no
// texture sheet and would render the dwarf blank every frame.
export class SleepGoal extends CompositeGoal {
  holding: boolean;
  elapsed: number;

  constructor(dwarf: IDwarf) {
    super(dwarf, 'Idle');
    this.holding = false;
    this.elapsed = 0;
  }

  Activate() {
    super.Activate();

    let from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    // The path graph holds integer cells only (ShortestUnweightedPath returns
    // [] for off-grid endpoints), and house doors sit on fractional offsets
    // (MainHouse door = +1.5) — quantize the door to its cell, mirroring the
    // from flooring every job goal applies. Without this the walk would
    // always degrade to sleep-in-place.
    let door = this.dwarf.home!.GetDoorPosition();
    door.x = Math.floor(door.x);
    door.y = Math.floor(door.y);

    this.subGoals.Push(new FollowPathGoal(
      this.dwarf,
      MapService.Instance.paths.ShortestUnweightedPath(from, door)));
    this.completed = false;
  }

  Run(delta: number): Vector3 {
    let returnValue = super.Run(delta);

    if (this.completed) {
      if (!this.holding) {
        // The walk drained (or never had anywhere to go): begin the hold.
        this.holding = true;
        this.completed = false;
      } else {
        this.elapsed += delta;
        if (this.elapsed >= SLEEP_DURATION) {
          this.dwarf.Wake();
          // completed stays true — the cycle is done and the composite is
          // popped by the owner (LifeGoal).
        } else {
          this.completed = false;
        }
      }
    }

    return returnValue;
  }
}
