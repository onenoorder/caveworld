import { ITask } from '_tasks/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { IJob } from '_jobs/index';
import { IStack, Stack } from '_utilities/index';
import { IGoal } from '_goals/index';

abstract class Job implements IJob {
  position: Vector3;
  height: number;
  width: number;
  dwarfs: IDwarf[];
  dwarfsLimit: number;
  name: string;
  state: number;
  tasks: IStack<ITask>;

  constructor(position: Vector3, height: number, width: number, name: string, state: number, dwarfsLimit: number) {
    this.position = position;
    this.height = height
    this.width = width;
    this.dwarfs = [];
    this.name = name;
    this.state = state;
    this.dwarfsLimit = dwarfsLimit;

    this.tasks = new Stack<ITask>();
  }
  
  Destroy(): void {
    while(this.tasks.Size() > 0) {
      this.tasks.Pop();
    }
  }

  IsFull(): boolean {
    return this.dwarfs.length >= this.dwarfsLimit;
  }

  CanAssign(_dwarf: IDwarf): boolean {
    return true;
  }

  AddDwarf(dwarf: IDwarf) {
    this.dwarfs.push(dwarf);
  }

  // CAV-034 (architecture D4): the release seam. The base verdict is
  // ALWAYS false — no existing job ever releases, so every pre-existing
  // behavior stays byte-identical; only ProductionJob overrides this.
  ShouldRelease(_dwarf: IDwarf): boolean {
    return false;
  }

  // Splice the dwarf out of the roster — the House.Remove/Storage.Remove/
  // Factory.Remove splice precedent. Deliberately no-op-safe: releasing an
  // absent dwarf (or a second call) is a silent nothing, which makes the
  // boundary-release path idempotent for free (rapid toggling, D4
  // corollary 8).
  Release(dwarf: IDwarf): void {
    const index = this.dwarfs.indexOf(dwarf, 0);
    if (index > -1) {
      this.dwarfs.splice(index, 1);
    }
  }

  Tick(delta: number): void {}

  Work(dwarf: IDwarf): IGoal | null {
    var task: ITask | undefined = this.tasks.Pop();
    return task ? task.Work(dwarf) : null;
  }

  IsCompleted(): boolean {
    return this.tasks.Size() === 0;
  }
}

export { Job };