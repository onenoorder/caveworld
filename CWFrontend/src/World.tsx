import * as THREE from 'three';
import { Vector3 } from 'three';
import { IEntity, Stair } from '_entities/index';
import WorldRuntime from './WorldRuntime';
import { TextureService, EntityService, SpawnService, MapService, PlacementService, InteractionService, InventoryService, JobService } from '_services/index';
import { SmallStorageHouse } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';
import { RedDwarf } from '_dwarfs/index';
import { UserInput } from '_controls/index';

// Quarry-blue (#3a6a8a) — "Selection highlight" per Style Guide.
const HIGHLIGHT_COLOR = 0x3a6a8a;

class World {
  container: any;
  runtime: WorldRuntime;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: THREE.Clock;
  userInput: UserInput;
  spawnService: SpawnService;
  // Hover tint is a render-loop concern, distinct from sticky selection.
  hoveredEntity: IEntity | null;
  hoveredEntityOriginalColor: THREE.Color | null;
  private hoveredEntityOriginalMaterials: Array<{
    material: THREE.MeshBasicMaterial;
    color: THREE.Color;
  }>;

  constructor(container: any) {
    this.container = container;

    // WebGL/texture bootstrap (renderer, camera, scene, MapService/Cave atlas,
    // MainHouse) lives in the WorldRuntime shell, which is excluded from the
    // coverage gate per the test-strategy allow-list. Everything the simulation
    // needs afterwards stays reachable through the fields below.
    this.runtime = new WorldRuntime(container);

    this.renderer = this.runtime.renderer;
    this.scene = this.runtime.scene;
    this.camera = this.runtime.camera;

    this.clock = new THREE.Clock();

    this.hoveredEntity = null;
    this.hoveredEntityOriginalColor = null;
    this.hoveredEntityOriginalMaterials = [];

    this.userInput = new UserInput(this.container, this.camera, this.renderer);

    this.spawnService = new SpawnService(this.runtime.mainHouse.GetDoorPosition());

    this.camera.position.x = this.runtime.mainHouse.position.x + 3;
    this.camera.position.y = this.runtime.mainHouse.position.y + 3;
    this.camera.position.z = 10;

    // E2E/debug hook: exposes the live simulation and the app-bundle service
    // singletons so Cypress specs can assert mesh/material state (Three.js
    // draws into an opaque canvas, invisible to the DOM) without a second
    // module graph. Read-only from the tests' point of view, plus two seed
    // helpers for entities the early game cannot create from the toolbar yet.
    (window as any).__cw = {
      world: this,
      container: this.container,
      // CAV-021 (IP9 delta): InventoryService joins the exposed services —
      // specs seed dwarf carried goods through the real CAV-019 write API.
      services: { EntityService, MapService, PlacementService, InteractionService, InventoryService, JobService },
      helpers: {
        // Projected screen (client) position of a grid cell centre, resolved
        // through the live camera — Cypress hovers with document coordinates.
        worldToScreen: (x: number, y: number) => {
          // Project needs up-to-date world/projection matrices; the render
          // loop refreshes them, but a caller between frames (e.g. a spec
          // right after seeding entities) must not see stale matrices.
          this.camera.updateMatrixWorld();
          this.camera.updateProjectionMatrix();
          const projected = new THREE.Vector3(x + 0.5, y + 0.5, 0).project(this.camera);
          const canvas = this.renderer.domElement;
          const rect = canvas.getBoundingClientRect();
          return {
            x: rect.left + ((projected.x + 1) / 2) * rect.width,
            y: rect.top + ((1 - projected.y) / 2) * rect.height,
          };
        },
                addDwarf: (x: number, y: number) => {
          const dwarf = new RedDwarf(new Vector3(x, y, 0), null);
          // CAV-026: seed dwarfs start homeless and are assigned by the
          // SpawnService when an eligible non-main house has capacity.
          EntityService.Instance.AddDwarf(dwarf);
          return dwarf;
        },
        addStair: (x: number, y: number) => {
          const stair = new Stair(new Vector3(x, y, 0));
          EntityService.Instance.AddStair(stair);
          return stair;
        },
        // CAV-023 (test design WLD-01): seed a storage house with stock —
        // goods the early game cannot produce yet (nothing in live gameplay
        // fills storages). Registers a real built SmallStorageHouse at the
        // cell through the RegisterSeed-style direct path (registry + scene +
        // map — deliberately NOT AddBuilding, whose construction branch would
        // give the seeded storage its own goods requirements and prep job),
        // then stocks it through the real InventoryService.Add. `item` is an
        // ItemIds value or its name (specs cannot import the enum — they live
        // outside the app bundle).
        seedStorage: (x: number, y: number, item: ItemIds | string, qty: number) => {
          const itemKey = typeof item === 'string' ? (ItemIds as any)[item] : item;
          const storage = new SmallStorageHouse(new THREE.Vector3(x, y, 0));
          storage.state = 4;
          EntityService.Instance.buildings.push(storage);
          this.scene.add(storage.BuildObject());
          MapService.Instance.Build(storage.position, storage.height, storage.width);
          InventoryService.Instance.Add(storage, itemKey, qty);
          return storage;
        },
      },
    };
  }

  destroy() {
    this.clock.stop();

    TextureService.Instance.Destroy();
    InteractionService.Instance.Destroy();
    MapService.Instance.Destroy();
    EntityService.Instance.Destroy();
    PlacementService.Instance.Destroy();
    this.userInput.Destroy();

    this.scene.clear();

    this.renderer.clear();
    this.renderer.dispose();
  }

  tick() {
    const delta = this.clock.getDelta();

    MapService.Instance.Tick(delta);
    PlacementService.Instance.SetPosition(this.userInput.selectedCell);

    this.updateHover();

    EntityService.Instance.Tick(delta);
    this.spawnService.Tick(delta);

    this.camera.position.x += this.userInput.movement.x * this.userInput.cameraSpeedAtZoomLevel * delta;
    this.camera.position.y += this.userInput.movement.y * this.userInput.cameraSpeedAtZoomLevel * delta;
    this.camera.position.z += this.userInput.movement.z;
    this.userInput.movement.z = 0;
  }

  updateHover() {
    if (!this.userInput.mouse.isMouseOver) {
      this.clearHover();
      return;
    }

    const entity = EntityService.Instance.GetEntityAtPosition(this.userInput.selectedCell);

    if (entity === this.hoveredEntity)
      return;

    this.clearHover();

    if (entity) {
      this.hoveredEntityOriginalMaterials = this.getMaterials(entity).map(material => ({
        material,
        color: material.color.clone(),
      }));
      this.hoveredEntityOriginalColor = this.hoveredEntityOriginalMaterials[0]?.color.clone() || null;
      this.hoveredEntityOriginalMaterials.forEach(({ material }) =>
        material.color.setHex(HIGHLIGHT_COLOR));
      this.hoveredEntity = entity;
    }
  }

  clearHover() {
    if (this.hoveredEntity) {
      this.hoveredEntityOriginalMaterials.forEach(({ material, color }) =>
        material.color.copy(color));
      this.hoveredEntityOriginalMaterials = [];
      this.hoveredEntityOriginalColor = null;
      this.hoveredEntity = null;
    }
  }

  private getMaterials(entity: IEntity): THREE.MeshBasicMaterial[] {
    const materials: THREE.MeshBasicMaterial[] = [];
    entity.object.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh)
        return;

      const meshMaterials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      meshMaterials.forEach(material => {
        if (material instanceof THREE.MeshBasicMaterial)
          materials.push(material);
      });
    });
    return materials;
  }

  getMaterial(entity: IEntity): THREE.MeshBasicMaterial {
    return entity.object.material as THREE.MeshBasicMaterial;
  }

  render() {
    this.tick();
    this.renderer.render(this.scene, this.camera);
  }

  start() {
    this.renderer.setAnimationLoop(this.render.bind(this));
  }

  stop() {
    this.renderer.setAnimationLoop(null);
  }
}

export default World;
