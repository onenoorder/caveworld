import { Vector3 } from 'three';
import { ITickableEntity, IWithTextureService } from 'entities';
import { IHouse } from '_buildings/houses';
import { IGoal } from '_goals/index';
import { IJob } from '_jobs/index';
import { DwarfKind } from '_utilities/Enums';
import { CarriedGoods } from './CarriedGoods';

export interface IDwarf extends ITickableEntity, IWithTextureService, CarriedGoods {
  velocity: Vector3;
  velocityCalculate: Vector3;
	home: IHouse | null;
	kind: DwarfKind;
	speed: Vector3;
	maxSpeed: Vector3;
	direction: Vector3;
		rotation: number;
	goal: IGoal;
	job: IJob | null;
	// CAV-026 (architecture D1): fatigue read surface — plain data mirroring
	// the inline home/job precedent. All mutation stays inside Dwarf
	// (UpdateNeeds / Wake).
	awakeTime: number;
		tired: boolean;
	// CAV-028 (architecture D4): the digger's completed-cell tally - plain
	// data, monotonic for the dwarf's life, never reset (AC-1: grants persist
	// across dig cells and jobs). Single writer: DigGoal, at the once-per-cell
	// completion seam (digProgress 140 -> MapService.Free). The 1-per-2-cells
	// rule reads dugCells % DIG_CELLS_PER_STONE - never the carried count,
	// which delivery drains.
	dugCells: number;
	// CAV-026 (architecture D1/D4): SleepGoal holds an IDwarf-typed reference
	// and ends the sleep hold by resetting the interval — the contract must
	// expose the reset, not just the accumulator (the concrete Dwarf is the
	// single writer).
	Wake(): void;
}