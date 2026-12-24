import * as THREE from 'three';
import { Mesh } from 'three';
import type { IDwarf } from '_entities/dwarfs/index';
import { InventoryService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { Plant, SeedCellSource } from '_buildings/index';
import { IPlant } from '_buildings/index';

const TREE_HARVEST_SECONDS = 60;
// CAV-027 (architecture D2): LogsPerTree now names the Log yield (the value
// semantics are unchanged — 3 items per mature section).
const TREE_LOGS_PER_TREE = 3;

class Tree extends Plant {
  private static nextId: number = 1;
  static readonly MatureFrame = 15;
  static readonly HarvestSeconds = TREE_HARVEST_SECONDS;
  static readonly LogsPerTree = TREE_LOGS_PER_TREE;

  readonly id: number;
  reservedJobId: number | null = null;
  harvestElapsed: number = 0;
  harvestDwarf: IDwarf | null = null;
  private harvestComplete: boolean = false;
  private objectBuilt: boolean = false;

  constructor(position: THREE.Vector3, seedCellSource?: SeedCellSource) {
    super('Tree', position, 3, 1, 16, seedCellSource);
    this.id = Tree.nextId++;
  }

  get IsMature(): boolean {
    return this.frame === Tree.MatureFrame;
  }

  get IsHarvesting(): boolean {
    return this.harvestDwarf !== null;
  }

  Tick(delta: number): void {
    this.TickGrowth(delta);
  }

  BuildObject(): Mesh {
    if (this.objectBuilt)
      return this.object;

    const object = super.BuildObject() as Mesh;
    this.objectBuilt = true;
    return object;
  }

  SetRenderPosition(position: THREE.Vector3): void {
    this.object.position.copy(position);
  }

  Seed(cell: THREE.Vector3): IPlant {
    // Seeded plants are planted by definition (architecture D6): visible at
    // frame 0 with growth + seeding running — no dwarf, no PlantingJob.
    const offspring = new Tree(cell);
    offspring.Plant();
    return offspring;
  }

  TryStartHarvest(jobId: number, dwarf: IDwarf): boolean {
    if (!this.IsMature ||
        this.reservedJobId !== jobId ||
        this.IsHarvesting ||
        dwarf.carriedItem !== null ||
        dwarf.carriedCount !== 0)
      return false;

    this.harvestElapsed = 0;
    this.harvestDwarf = dwarf;
    return true;
  }

  TickHarvest(delta: number): boolean {
    if (!this.IsHarvesting || this.harvestComplete)
      return false;

    this.harvestElapsed += delta;
    if (this.harvestElapsed < Tree.HarvestSeconds)
      return false;

    const dwarf = this.harvestDwarf;
    if (!dwarf)
      return false;

        // CAV-027 (architecture D2): the yield flips Wood → Log. Trees stay the
    // only log origin (harvest semantics reused from master as-is); planks
    // enter the world only through the Woodworks production loop.
    const reward = InventoryService.Instance.Give(
      dwarf, ItemIds.Log, Tree.LogsPerTree);
    if (reward.accepted !== Tree.LogsPerTree) {
      throw new Error(
        `Tree harvest could not grant all ${Tree.LogsPerTree} Logs`);
    }

    this.harvestComplete = true;
    return true;
  }

  CancelReservation(): void {
    if (!this.IsHarvesting)
      this.reservedJobId = null;
  }

  Destroy(): void {
    if (!this.objectBuilt)
      return;
    this.object.geometry.dispose();
    const materials = Array.isArray(this.object.material)
      ? this.object.material
      : [this.object.material];
    materials.forEach(material => material.dispose());
    this.object = new Mesh();
    this.objectBuilt = false;
  }

  IsConnectedTo(other: Tree): boolean {
    return this.IsConnectedToPosition(other.position);
  }

  IsConnectedToPosition(position: THREE.Vector3): boolean {
    const verticalOverlap = this.position.y < position.y + 3 &&
      position.y < this.position.y + 3;
    const horizontalTouch = this.position.x + 1 === position.x ||
      position.x + 1 === this.position.x;
    const sameColumn = this.position.x === position.x;
    const verticalTouch = this.position.y + 3 === position.y ||
      position.y + 3 === this.position.y;
    return (horizontalTouch && verticalOverlap) || (sameColumn && verticalTouch);
  }
}

export { Tree };
