import { Vector3 } from 'three';
import { ITickableEntity, IWithTextureService } from 'entities';
import { IInventory } from './inventory/IInventory';

export interface IBuilding extends ITickableEntity, IWithTextureService {
  name: string;
  door: number;
  buildProgress: number;
  state: number;
  inventory: IInventory;
  isMine?: boolean;
  // CAV-034 (architecture D1/D5): the operational gate, typed optional on the
  // interface because the flag READERS hold IBuilding references (the
  // ProductionJob assignment gate and the panel projection) while the flag
  // itself lives on the base Building. Optional + `?? true` keeps every
  // existing IBuilding-shaped double and stub compiling unchanged.
  isOperational?: boolean;
  SetOperational?(on: boolean): void;
  // CAV-034 (architecture D5): the factory-family marker — the isMine
  // precedent (CAV-030). Panel visibility is family-based (never recipe-
  // based), so the inert mines keep their toggle and a future factory
  // subclass is toggleable by inheritance alone.
  isFactory?: boolean;

    GetDoorPosition(): Vector3;
  GetLeftCorner(): Vector3;
  GetRightCorner(): Vector3;
  Build(delta: number): void;
  IsBuild(): boolean;
  // CAV-043: the panel projection asks this — "is the building FULLY built
  // in its family's own terms?" The base answers for the standard Build()
  // path (state 4); families with a deeper construction ladder (mines
  // complete at state 6) override it. Completion is never re-derived from
  // a raw state number in the view layer.
  IsFullyBuilt(): boolean;
}