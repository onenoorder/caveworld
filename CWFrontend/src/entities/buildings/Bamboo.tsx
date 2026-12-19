import { Material, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import type { IDwarf } from '_entities/dwarfs/index';
import { InventoryService, TextureService } from '_services/index';
import { ItemIds } from '_utilities/Enums';

const BAMBOO_FRAME_COUNT = 33;
const BAMBOO_GROWTH_SPEED_MULTIPLIER = 6;
const BAMBOO_HARVEST_FRAME_SECONDS = 2;
const BAMBOO_ITEMS_PER_SECTION = 6;

class Bamboo {
  private static nextId: number = 1;
  static readonly FrameCount = BAMBOO_FRAME_COUNT;
  static readonly MatureFrame = BAMBOO_FRAME_COUNT - 1;
  static readonly GrowthSpeedMultiplier = BAMBOO_GROWTH_SPEED_MULTIPLIER;

  readonly id: number;
  position: Vector3;
  planted: boolean;
  frame: number = 0;
  growthElapsed: number = 0;
  harvestFrame: number | null = null;
  harvestElapsed: number = 0;
  harvestDwarf: IDwarf | null = null;
  reservedJobId: number | null = null;
  object: Mesh = new Mesh();
  private objectBuilt: boolean = false;
  private harvestComplete: boolean = false;

  constructor(position: Vector3, planted: boolean = false) {
    this.id = Bamboo.nextId++;
    this.position = position.clone();
    this.planted = planted;
  }

  get IsMature(): boolean {
    return this.frame === Bamboo.MatureFrame;
  }

  get IsHarvesting(): boolean {
    return this.harvestFrame !== null;
  }

  Plant(): void {
    this.planted = true;
    this.object.visible = true;
  }

  BuildObject(): Mesh {
    if (this.objectBuilt)
      return this.object;

    this.object = new Mesh(
      new PlaneGeometry(1, 2),
      new MeshBasicMaterial({
        map: TextureService.Instance.GetBuildingTextureWithState(
          'Bamboo', this.frame, Bamboo.MatureFrame),
        depthTest: false,
        transparent: true,
      }));
    this.object.visible = this.planted;
    this.objectBuilt = true;
    return this.object;
  }

  SetRenderPosition(position: Vector3): void {
    this.object.position.copy(position);
  }

  TryStartHarvest(jobId: number, dwarf: IDwarf): boolean {
    if (!this.IsMature ||
        this.reservedJobId !== jobId ||
        this.IsHarvesting ||
        dwarf.carriedItem !== null ||
        dwarf.carriedCount !== 0)
      return false;

    this.harvestFrame = 33;
    this.harvestElapsed = 0;
    this.harvestDwarf = dwarf;
    this.SetTexture('Bamboo33');
    return true;
  }

  CancelReservation(): void {
    if (!this.IsHarvesting)
      this.reservedJobId = null;
  }

  Tick(delta: number): boolean {
    if (!this.planted || this.harvestComplete)
      return false;

    if (this.IsHarvesting)
      return this.TickHarvest(delta);

    this.TickGrowth(delta);
    return false;
  }

  Destroy(): void {
    if (!this.objectBuilt)
      return;
    this.object.geometry.dispose();
    (this.object.material as Material).dispose();
    this.object = new Mesh();
    this.objectBuilt = false;
  }

  IsConnectedTo(other: Bamboo): boolean {
    return this.IsConnectedToPosition(other.position);
  }

  IsConnectedToPosition(position: Vector3): boolean {
    const verticalOverlap = this.position.y < position.y + 2 &&
      position.y < this.position.y + 2;
    const horizontalTouch = this.position.x + 1 === position.x ||
      position.x + 1 === this.position.x;
    const sameColumn = this.position.x === position.x;
    const verticalTouch = this.position.y + 2 === position.y ||
      position.y + 2 === this.position.y;
    return (horizontalTouch && verticalOverlap) || (sameColumn && verticalTouch);
  }

  private TickGrowth(delta: number): void {
    this.growthElapsed += delta * Bamboo.GrowthSpeedMultiplier;
    const frame = Math.min(
      Bamboo.MatureFrame,
      Math.floor(this.growthElapsed / 60));
    if (frame === this.frame)
      return;

    this.frame = frame;
    this.SetTextureWithState(frame);
  }

  private TickHarvest(delta: number): boolean {
    this.harvestElapsed += delta;
    if (this.harvestElapsed < BAMBOO_HARVEST_FRAME_SECONDS)
      return false;

    this.harvestElapsed -= BAMBOO_HARVEST_FRAME_SECONDS;
    if ((this.harvestFrame as number) < 35) {
      this.harvestFrame = (this.harvestFrame as number) + 1;
      this.SetTexture('Bamboo' + this.harvestFrame.toString());
      return false;
    }

    const dwarf = this.harvestDwarf as IDwarf;
    const reward = InventoryService.Instance.Give(
      dwarf, ItemIds.Bamboo, BAMBOO_ITEMS_PER_SECTION);
    if (reward.accepted !== BAMBOO_ITEMS_PER_SECTION) {
      throw new Error(
        `Bamboo harvest could not grant all ${BAMBOO_ITEMS_PER_SECTION} Bamboo items`);
    }

    this.harvestComplete = true;
    return true;
  }

  private SetTextureWithState(frame: number): void {
    if (!this.objectBuilt)
      return;
    (this.object.material as MeshBasicMaterial).map =
      TextureService.Instance.GetBuildingTextureWithState(
        'Bamboo', frame, Bamboo.MatureFrame);
  }

  private SetTexture(name: string): void {
    if (!this.objectBuilt)
      return;
    (this.object.material as MeshBasicMaterial).map =
      TextureService.Instance.GetBuildingTexture(name);
  }
}

export { Bamboo };
