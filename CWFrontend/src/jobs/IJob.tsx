import { IGoal } from '_goals/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs';

export interface IJob {
  position: Vector3;
  height: number;
  width: number;
  dwarfs: IDwarf[];
  name: string;
  state: number;

  IsFull(): boolean;
  CanAssign(dwarf: IDwarf): boolean;
  AddDwarf(dwarf: IDwarf): void;
  // CAV-034 (architecture D4): the scoped release seam — the codebase's
  // first job-release path. ShouldRelease re-evaluates the live OFF state
  // at every goal boundary; Release splices the dwarf out of the job's
  // roster. Base implementations keep every existing job byte-identical
  // (base ShouldRelease is always false; Release is a no-op-safe splice).
  ShouldRelease(dwarf: IDwarf): boolean;
  Release(dwarf: IDwarf): void;
  Tick(delta: number): void;
  Work(dwarf: IDwarf): IGoal | null;
  IsCompleted(): boolean;
  Destroy(): void;
}