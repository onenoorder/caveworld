import * as THREE from 'three';
import { MeshBasicMaterial, Vector3 } from 'three';
import { IBuilding } from '.';
import { TextureService } from '_services/index';
import { Inventory } from './inventory/Inventory';
import { IInventory } from './inventory/IInventory';
import { GetSlotCount } from './inventory/BuildingInventoryConfig';
import { GetSlotAllowedKinds } from './inventory/ProductionRecipes';

abstract class Building implements IBuilding {
  position: THREE.Vector3;
  object: THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
  height: number;
  width: number;
  name: string;
  door: number;
  state: number = 0;
  buildProgress: number = 0;
  buildTotal: number;
  inventory: IInventory;
  // CAV-034 (architecture D1): the operational gate lives on the base —
  // the two flag readers (ProductionJob.CanAssign/ShouldRelease and the
  // panel projection) hold IBuilding-typed references, so base placement
  // is the only one reachable without per-family casts. Houses, storages,
  // plants, and trees carry the dormant field harmlessly: data on every
  // building ≠ control on every panel (visibility is the panel's
  // canToggle projection, D5). Default true — nothing changes until the
  // player toggles.
  isOperational: boolean = true;

  constructor(name: string, position: THREE.Vector3, height: number, width: number, door: number) {
    this.position = position;
    this.height = height;
    this.width = width;
    this.name = name;
    this.door = door;
    this.buildTotal = height * width * 10;
    this.object = new THREE.Mesh();
        // CAV-022 (architecture D2): one attach point covers both construction
    // paths (BuildingFactory and the direct MainHouse spawn); plants and any
    // unconfigured name resolve to an inert 0-slot inventory.
    // CAV-027 (architecture D4): a production building's inventory is
    // kind-gated — Woodworks slots 0–1 accept Log, slots 2–3 accept Planks;
    // every other building gets undefined and keeps today's any-kind slots.
    this.inventory = new Inventory(GetSlotCount(name), GetSlotAllowedKinds(name));
  }

  BuildObject() {
    const geometry = new THREE.PlaneGeometry(this.width, this.height);
    this.object = new THREE.Mesh(geometry, this.CreateMaterial());
    this.object.position.x += this.position.x + (this.width / 2);
    this.object.position.y += this.position.y + (this.height / 2);
    return this.object;
  }

  CreateMaterial(): THREE.Material {
    return new THREE.MeshBasicMaterial({ color: 0xffff00 });
  }

  GetDoorPosition(): THREE.Vector3 {
    let doorPosition = this.position.clone();
    doorPosition.x += this.door;
    return doorPosition;
  }

  GetLeftCorner(): THREE.Vector3 {
    return this.position.clone();
  }

  GetRightCorner(): THREE.Vector3 {
    return this.GetLeftCorner().add(new Vector3(this.width - 1));
  }

  Build(delta: number) {
    this.buildProgress += delta;

    if (this.state < 1 && this.buildProgress >= this.buildTotal * 0.25) {
      this.state = 1;
      (this.object.material as MeshBasicMaterial).map = TextureService.Instance.GetBuildingTextureWithState(this.name, this.state);
    } else if (this.state < 2 && this.buildProgress >= this.buildTotal * 0.50) {
      this.state = 2;
      (this.object.material as MeshBasicMaterial).map = TextureService.Instance.GetBuildingTextureWithState(this.name, this.state);
    } else if (this.state < 3 && this.buildProgress >= this.buildTotal * 0.75) {
      this.state = 3;
      (this.object.material as MeshBasicMaterial).map = TextureService.Instance.GetBuildingTextureWithState(this.name, this.state);
    } else if (this.state < 4 && this.IsBuild()) {
      this.state = 4;
      (this.object.material as MeshBasicMaterial).map = TextureService.Instance.GetBuildingTextureWithState(this.name, this.state);
    }
  }

    IsBuild(): boolean {
    return this.buildProgress >= this.buildTotal;
  }

  // CAV-043: completion of the STANDARD Build() path — houses, factories,
  // storages and plants complete at state 4, so the base answer is
  // state === 4. Born-built MainHouse (state 4, buildProgress 0) answers
  // true BY DESIGN: the question is "fully built?", and IsBuild() is NOT
  // that answer — it is progress-based and stays false forever on
  // MainHouse (the CAV-022 trap the InventoryService comments document).
  // Identical to the panel's former raw `state === 4` check for every
  // non-mine family: zero behavior change on this path.
  IsFullyBuilt(): boolean {
    return this.state === 4;
  }

  // CAV-034 (architecture D1): the single write path for the operational
  // gate — the panel's SetBuildingOperational seam calls exactly this.
  // Synchronous, side-effect-free (the release that follows a toggle-off
  // is evaluated lazily at the dwarf's next goal boundary, never eagerly).
  SetOperational(on: boolean): void {
    this.isOperational = on;
  }

  Tick(delta: number): void {}

  Destroy() {
    this.object.clear();
  }
}

export { Building };