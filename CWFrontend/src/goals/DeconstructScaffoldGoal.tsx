import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { Goal } from '_goals/index';
import { Scaffold } from '_entities/index';
import { ScaffoldService } from '_services/index';

export class DeconstructScaffoldGoal extends Goal {
  lastAction: number = 0;
  scaffold: Scaffold;

  constructor(dwarf: IDwarf, scaffold: Scaffold) {
    super(dwarf, 'Idle', 0);
    this.scaffold = scaffold;
  }

  GetName(): string {
    return 'Idle';
  }

    Run(delta: number): Vector3 {
    let returnValue = super.Run(delta);

    // CAV-035 (test design S-03): a completed leaf never re-fires —
    // RemoveScaffold must run exactly once per scaffold. The composite pops
    // a completed leaf before it can run again; this guard keeps direct
    // repeated Run calls (double tick, test harness) equally safe.
    if (this.completed) {
      return returnValue;
    }

    this.lastAction += delta;
    if (this.lastAction > 0.2) {
      this.state += Math.floor(this.lastAction / 0.1);
      if (this.state > 4) {
        ScaffoldService.Instance.RemoveScaffold(this.scaffold);
        this.completed = true;
      }
    
      this.lastAction = 0;
    }

    return returnValue;
  }
}