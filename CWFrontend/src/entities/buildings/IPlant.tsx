import { Vector3 } from 'three';
import { IBuilding } from '_buildings/index';

// CAV-004: seeding may create an offspring entity or add a section to a
// field-owning plant.
export interface IPlant extends IBuilding {
  planted: boolean;
  Plant(): void;
  Seed(cell: Vector3): IPlant;
}
