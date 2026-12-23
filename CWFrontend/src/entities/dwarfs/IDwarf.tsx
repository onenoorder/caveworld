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
	// CAV-026 (architecture D1/D4): SleepGoal holds an IDwarf-typed reference
	// and ends the sleep hold by resetting the interval — the contract must
	// expose the reset, not just the accumulator (the concrete Dwarf is the
	// single writer).
	Wake(): void;
}