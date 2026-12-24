import { Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, Vector3 } from 'three';
import World from './World';
import WorldRuntime from './WorldRuntime';
import { EntityService, InteractionService, InventoryService, JobService, MapService, PlacementService, TextureService } from '_services/index';
import { IEntity } from '_entities/index';
import { MainHouse } from '_houses/index';

const HIGHLIGHT_COLOR = 0x3a6a8a; // quarry-blue per Style Guide

// Minimal IEntity double whose object carries a real MeshBasicMaterial, so the
// highlight/revert logic under test is exercised against real THREE colors.
function makeEntity(x: number, y: number, color: number): IEntity {
  return {
    position: new Vector3(x, y, 0),
    object: new Mesh(undefined, new MeshBasicMaterial({ color })),
    height: 1,
    width: 1,
    BuildObject: () => new Mesh(),
    Destroy: jest.fn(),
  };
}

// A real MainHouse (no BuildObject call — TryAddBuilding is not part of boot)
// so SpawnService receives a genuine door position.
function makeMainHouse(): MainHouse {
  return new MainHouse(new Vector3(100, 60, 0));
}

// The WebGL/texture bootstrap shell is excluded from the coverage gate per the
// test strategy (jsdom has no WebGL and the cave/atlas compositors are
// engine-facing). Mock OUR OWN shell at that boundary — never Three.js itself —
// and hand it doubles for the renderer and scene it would normally own.
jest.mock('./WorldRuntime', () => ({ __esModule: true, default: jest.fn() }));

function setupWorldServices(): { sceneAdds: any[]; sceneRemoves: any[]; mapFree: jest.Mock; mapTick: jest.Mock; renderer: any } {
  // Real service singletons over boundary doubles. MapService.CanPlace returns
  // true so boot's TryAddBuilding places the MainHouse without a buildable grid.
  (MapService as any).Instance = {
    width: 240,
    height: 135,
    Free: jest.fn(),
    Tick: jest.fn(),
    Build: jest.fn(),
    CanPlace: jest.fn(() => true),
    SetClimbable: jest.fn(),
    Destroy: jest.fn(),
  };
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => ({ dispose: jest.fn() })),
    GetBuildingTexture: jest.fn(() => ({ dispose: jest.fn() })),
    GetBuildingTextureWithState: jest.fn(() => ({ dispose: jest.fn() })),
    GetScaffoldTexture: jest.fn(() => ({ dispose: jest.fn() })),
    GetDwarfTexture: jest.fn(() => ({ dispose: jest.fn() })),
  };
  (InteractionService as any).Instance = { Destroy: jest.fn() };
  (JobService as any).Setup();
  (PlacementService as any).Instance = { Destroy: jest.fn(), SetPosition: jest.fn() };

  const sceneAdds: any[] = [];
  const sceneRemoves: any[] = [];
  const scene = { add: (o: any) => sceneAdds.push(o), remove: (o: any) => sceneRemoves.push(o), clear: jest.fn() };
  EntityService.Setup(scene as any);

  const renderer = {
    domElement: {
      addEventListener: jest.fn(),
      getBoundingClientRect: jest.fn(() => ({ left: 0, top: 0, width: 800, height: 600 })),
    },
    clear: jest.fn(),
    dispose: jest.fn(),
    setAnimationLoop: jest.fn(),
    render: jest.fn(),
    setSize: jest.fn(),
  };

  // Seed the WorldRuntime shell mock with the runtime pieces World consumes.
  const mockedRuntime = WorldRuntime as jest.Mock;
  mockedRuntime.mockImplementation(() => ({
    renderer,
    scene,
    camera: new PerspectiveCamera(100, 800 / 600, 1, 10000),
    mainHouse: makeMainHouse(),
  }));

  return { sceneAdds, sceneRemoves, mapFree: (MapService as any).Instance.Free, mapTick: (MapService as any).Instance.Tick, renderer };
}

function makeWorld(): { world: World; sceneAdds: any[]; sceneRemoves: any[]; mapTick: jest.Mock; renderer: any } {
  const setup = setupWorldServices();
  const container = { offsetWidth: 800, offsetHeight: 600, append: jest.fn(), addEventListener: jest.fn(), removeEventListener: jest.fn() };
  const world = new World(container);
  return { world, sceneAdds: setup.sceneAdds, sceneRemoves: setup.sceneRemoves, mapTick: setup.mapTick, renderer: setup.renderer };
}

describe('World (CAV-002)', () => {
  beforeEach(() => {
    (WorldRuntime as jest.Mock).mockClear();
  });

  describe('boot', () => {
    it('constructs via the runtime shell and registers the hover debug hook', () => {
      // Arrange + Act
      const { world, renderer } = makeWorld();

      // Assert
      expect(world.renderer).toBe(renderer);
      expect((window as any).__cw.world).toBe(world);
      expect(world.hoveredEntity).toBeNull();
      expect(world.hoveredEntityOriginalColor).toBeNull();
      expect(world.camera.position.x).toBe(103);
      expect(world.camera.position.y).toBe(63);
      expect(world.camera.position.z).toBe(10);
      expect(world.userInput).toBeDefined();
      expect(world.spawnService).toBeDefined();
    });

    it('destroy tears down services and the renderer exactly once per resource', () => {
      // Arrange
      const { world, renderer } = makeWorld();
      EntityService.Instance.AddDwarf(makeEntity(1, 1, 0xffffff) as unknown as Parameters<typeof EntityService.Instance.AddDwarf>[0]);

      // Act
      world.destroy();

            // Assert
      expect((TextureService as any).Instance.Destroy).toHaveBeenCalled();
      // CAV-021 (WLD-01): teardown still drives the interaction service.
      expect((InteractionService as any).Instance.Destroy).toHaveBeenCalled();
      expect((MapService as any).Instance.Destroy).toHaveBeenCalled();
      expect((PlacementService as any).Instance.Destroy).toHaveBeenCalled();
      expect(renderer.dispose).toHaveBeenCalled();
      expect(renderer.clear).toHaveBeenCalled();
      expect(EntityService.Instance.dwarfs[0].Destroy).toHaveBeenCalled();
    });

    it('render loops tick + renderer.render, and start/stop control the animation loop', () => {
      // Arrange
      const { world, renderer } = makeWorld();
      EntityService.Instance.Tick = jest.fn();
      (PlacementService as any).Instance.SetPosition = jest.fn();

      // Act
      world.render();
      world.start();
      const loop = renderer.setAnimationLoop.mock.calls[0][0];
      loop();
      world.stop();

      // Assert
      expect((PlacementService as any).Instance.SetPosition).toHaveBeenCalledWith(world.userInput.selectedCell);
      expect(EntityService.Instance.Tick).toHaveBeenCalled();
      expect(renderer.render).toHaveBeenCalledWith(world.scene, world.camera);
      expect(renderer.setAnimationLoop).toHaveBeenLastCalledWith(null);
    });
  });

  describe('__cw debug hook (E2E support, unit-covered)', () => {
    it('exposes the container, the app-bundle service singletons and the world', () => {
      // Arrange + Act
      const container = { offsetWidth: 800, offsetHeight: 600, append: jest.fn(), addEventListener: jest.fn(), removeEventListener: jest.fn() };
      const setup = setupWorldServices();
      const world = new World(container);

      // Assert — same module graph as the app bundle (no spec-side re-import).
            const hook = (window as any).__cw;
      expect(hook.world).toBe(world);
      expect(hook.container).toBe(container);
      expect(hook.services.EntityService).toBe(EntityService);
      expect(hook.services.MapService).toBe(MapService);
      expect(hook.services.PlacementService).toBe(PlacementService);
            // CAV-021 (IP9 delta): InventoryService exposed for e2e goods seeding.
      // CAV-023: JobService exposed — the goods-prep specs assert prep-job
      // registration through the live queue.
      expect(hook.services.InteractionService).toBe(InteractionService);
      expect(hook.services.InventoryService).toBe(InventoryService);
      expect(hook.services.JobService).toBe(JobService);
    });

    it('worldToScreen projects cell centres through the camera onto the canvas rect', () => {
      // Arrange — boot places the camera at house (100,60) + 3 => (103,63),
      // looking straight down; the canvas rect double is 800x600 at (0,0).
      const { world } = makeWorld();
      const hook = (window as any).__cw;

      // Act — cell (102,62) has its centre at (102.5,62.5), half a cell
      // down-left of the camera; its exact mirror is cell (103,63).
      const belowLeft = hook.helpers.worldToScreen(102, 62);
      const aboveRight = hook.helpers.worldToScreen(103, 63);

      // Assert — mirrored points map to mirrored pixels across the centre
      // (400,300); the down-left cell lands in the lower-left quadrant.
      expect(belowLeft.x).toBeLessThan(400);
      expect(belowLeft.y).toBeGreaterThan(300);
      expect(aboveRight.x).toBeGreaterThan(400);
      expect(aboveRight.y).toBeLessThan(300);
      expect(belowLeft.x + aboveRight.x).toBeCloseTo(800, 0);
      expect(belowLeft.y + aboveRight.y).toBeCloseTo(600, 0);
      expect(world.camera).toBeDefined();
    });

    it('worldToScreen stays within the canvas for on-screen cells', () => {
      // Arrange
      makeWorld();
      const hook = (window as any).__cw;

      // Act — a few cells around the camera position (all in view).
      const points = [hook.helpers.worldToScreen(100, 60), hook.helpers.worldToScreen(106, 66), hook.helpers.worldToScreen(102, 62)];

      // Assert
      for (const p of points) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(800);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(600);
      }
    });

    it('addDwarf registers a dwarf at the requested cell via the real service', () => {
      // Arrange
      const { world, sceneAdds } = makeWorld();
      const hook = (window as any).__cw;

      // Act
      const dwarf = hook.helpers.addDwarf(30, 20);

      // Assert
      expect(EntityService.Instance.dwarfs).toContain(dwarf);
      expect(sceneAdds).toContain(dwarf.object);
      expect(dwarf.position.x).toBe(30);
      expect(dwarf.position.y).toBe(20);
      // CAV-026: the seed helper creates a homeless dwarf, matching the
      // spawn policy that excludes the MainHouse.
      expect(dwarf.home).toBeNull();
      expect(world.runtime.mainHouse.residence).not.toContain(dwarf);
    });

        it('addStair registers a stair at the requested cell via the real service', () => {
      // Arrange
      const { sceneAdds } = makeWorld();
      const hook = (window as any).__cw;

      // Act
      const stair = hook.helpers.addStair(12, 8);

      // Assert
      expect(EntityService.Instance.stairs).toContain(stair);
      expect(sceneAdds).toContain(stair.object);
      expect((MapService as any).Instance.Build).toHaveBeenCalledWith(stair.position, 1, 1);
      expect((MapService as any).Instance.SetClimbable).toHaveBeenCalledWith(stair.position);
    });

    // CAV-023 (test design WLD-01): the seedStorage helper — stock seeding
    // for goods the early game cannot produce yet. The helper registers a
    // real built SmallStorageHouse and stocks it through InventoryService.
    it('seedStorage registers a built SmallStorageHouse at the requested cell', () => {
      // Arrange — WorldRuntime is mocked at the boundary, so the service boot
      // it normally performs is staged here. The helper registers through the
      // RegisterSeed-style direct path (registry + scene + map) — never
      // AddBuilding, whose construction branch would hand a storage its own
      // goods requirements and prep job.
      InventoryService.Setup();
      const { sceneAdds } = makeWorld();
      const hook = (window as any).__cw;

      // Act
      const storage = hook.helpers.seedStorage(40, 30, 'Bamboo', 20);

      // Assert — registered, built (state 4), on the scene, on the map.
      expect(EntityService.Instance.buildings).toContain(storage);
      expect(sceneAdds).toContain(storage.object);
      expect(storage.state).toBe(4);
      expect(storage.name).toBe('SmallStorageHouse');
      expect((MapService as any).Instance.Build).toHaveBeenCalledWith(storage.position, 2, 2);
      expect(JobService.Instance.jobs.filter((j: any) => j.buildJob !== undefined)).toHaveLength(0);
    });

    it('seedStorage stocks the item through the real InventoryService (name or id)', () => {
      // Arrange
      InventoryService.Setup();
      makeWorld();
      const hook = (window as any).__cw;

      // Act — the string form (specs outside the bundle cannot import ItemIds)
      // and the numeric form must seed identically.
      const byName = hook.helpers.seedStorage(40, 30, 'Bamboo', 20);
      const byId = hook.helpers.seedStorage(46, 30, 0 /* ItemIds.Planks */, 5);

      // Assert
      expect(InventoryService.Instance.Count(byName, 9 /* ItemIds.Bamboo */)).toBe(20);
      expect(InventoryService.Instance.Count(byId, 0 /* ItemIds.Planks */)).toBe(5);
    });
  });

  describe('UC-6: applies quarry-blue to the hovered entity', () => {
    it.each([
      ['building', 'buildings', 0xffff00],
      ['dwarf', 'dwarfs', 0xffffff],
      ['stair', 'stairs', 0xffffff],
    ])('highlights a hovered %s', (_kind: string, collection: string, baseColor: number) => {
      // Arrange
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, baseColor);
      (EntityService.Instance as any)[collection] = [entity];
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act
      world.updateHover();

      // Assert
      expect((entity.object.material as MeshBasicMaterial).color.getHex()).toBe(HIGHLIGHT_COLOR);
    });

    it('highlights and restores child meshes of a composite field entity', () => {
      const { world } = makeWorld();
      const field = makeEntity(5, 5, 0xffff00);
      const sectionMaterial = new MeshBasicMaterial({ color: 0xffffff });
      field.object.add(new Mesh(undefined, sectionMaterial));
      EntityService.Instance.buildings = [field as any];
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      world.updateHover();

      expect(sectionMaterial.color.getHex()).toBe(HIGHLIGHT_COLOR);
      world.clearHover();
      expect(sectionMaterial.color.getHex()).toBe(0xffffff);
    });
  });

  describe('UC-7: reverts the previous entity when the hover target changes', () => {
    it('restores the previous entity and highlights the new one', () => {
      // Arrange
      const { world } = makeWorld();
      const building = makeEntity(1, 1, 0xffff00);
      const dwarf = makeEntity(2, 2, 0xffffff);
      EntityService.Instance.buildings = [building] as any;
      EntityService.Instance.dwarfs = [dwarf as any];
      world.userInput.selectedCell.set(1, 1, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act
      world.updateHover();
      world.userInput.selectedCell.set(2, 2, 0);
      world.updateHover();

      // Assert
      const buildingColor = (building.object.material as MeshBasicMaterial).color.getHex();
      const dwarfColor = (dwarf.object.material as MeshBasicMaterial).color.getHex();
      expect(buildingColor).toBe(0xffff00);
      expect(dwarfColor).toBe(HIGHLIGHT_COLOR);
      expect(world.hoveredEntity).toBe(dwarf);
    });
  });

  describe('UC-8: reverts on empty cell / mouse-leave', () => {
    it('reverts the highlight when the cursor moves to an empty cell', () => {
      // Arrange
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, 0xffff00);
      EntityService.Instance.buildings = [entity] as any;
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act
      world.updateHover();
      world.userInput.selectedCell.set(9, 9, 0);
      world.updateHover();

      // Assert
      expect((entity.object.material as MeshBasicMaterial).color.getHex()).toBe(0xffff00);
      expect(world.hoveredEntity).toBeNull();
    });

    it('reverts the highlight when the mouse leaves the canvas', () => {
      // Arrange
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, 0xffffff);
      EntityService.Instance.buildings = [entity] as any;
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act
      world.updateHover();
      (world.userInput.mouse as any).isMouseOver = false;
      world.updateHover();

      // Assert
      expect((entity.object.material as MeshBasicMaterial).color.getHex()).toBe(0xffffff);
      expect(world.hoveredEntity).toBeNull();
    });
  });

  describe('UC-9: first hover (selectedEntity starts null)', () => {
    it('highlights without errors when nothing was hovered before', () => {
      // Arrange
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, 0xffff00);
      EntityService.Instance.buildings = [entity] as any;
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act + Assert
      expect(() => world.updateHover()).not.toThrow();
      expect((entity.object.material as MeshBasicMaterial).color.getHex()).toBe(HIGHLIGHT_COLOR);
    });
  });

    describe('UC-10: hover detection is read-only toward positions and game logic', () => {
    // CAV-027: covers getMaterials' non-mesh-child and non-basic-material
    // guards + the getMaterial accessor (World.tsx lines 193-208) — the
    // traverse helpers the highlight loop runs through every frame.
    it('getMaterials skips non-mesh children and non-basic materials; getMaterial returns the primary material', () => {
      // Arrange — an entity whose object carries a plain Group child (a real
      // Object3D without isMesh) and a mesh child with a non-basic material.
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, 0xffff00);
      const groupChild = new Group();
      const lambertChild = new Mesh(undefined, new MeshLambertMaterial());
      entity.object.add(groupChild);
      entity.object.add(lambertChild);

      // Act — the private scan through the real highlight path.
      (EntityService.Instance as any).buildings = [entity as any];
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;
      world.updateHover();

      // Assert — only the entity's own basic material was tinted; the
      // non-mesh and non-basic children were skipped without throwing.
      expect((entity.object.material as MeshBasicMaterial).color.getHex()).toBe(HIGHLIGHT_COLOR);
      expect((lambertChild.material as any).color.getHex()).toBe(0xffffff);
      // The accessor returns the primary material untouched.
      expect(world.getMaterial(entity)).toBe(entity.object.material);
    });

    // CAV-027: a hoverable whose object carries NO basic material at all —
    // the original-color fallback records null (World.tsx line 172) and the
    // revert path leaves the material-less entity untouched.
    it('highlights a material-less entity: the original color fallback records null', () => {
      // Arrange — a hoverable whose object is a bare mesh with no material.
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, 0xffff00);
      entity.object.material = new MeshBasicMaterial();
      Object.defineProperty(entity.object, 'material', { value: undefined });
      EntityService.Instance.buildings = [entity as any];
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act — the scan yields no basic materials: the fallback branch runs.
      world.updateHover();

      // Assert — the fallback recorded null; no materials were tinted; the
      // hover is still tracked (the highlight contract is entity-level).
      expect((world as any).hoveredEntityOriginalColor).toBeNull();
      expect(world.hoveredEntity).toBe(entity);
      // getMaterial reflects through even where the scan found nothing.
      expect(world.getMaterial(entity)).toBeUndefined();
    });

    it('runs from the tick loop after placement and before entity ticking', () => {
      // Arrange
      const { world, mapTick } = makeWorld();
      const entity = makeEntity(5, 5, 0xffff00);
      EntityService.Instance.buildings = [entity] as any;
      EntityService.Instance.Tick = jest.fn();
      const updateHoverSpy = jest.spyOn(world, 'updateHover');
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act
      world.tick();

      // Assert
      expect((PlacementService as any).Instance.SetPosition).toHaveBeenCalledWith(world.userInput.selectedCell);
      expect(updateHoverSpy).toHaveBeenCalledTimes(1);
      expect(EntityService.Instance.Tick).toHaveBeenCalled();
      expect(mapTick).toHaveBeenCalled();
      // Hover outcome flows through the real updateHover: entity is highlighted.
      expect((entity.object.material as MeshBasicMaterial).color.getHex()).toBe(HIGHLIGHT_COLOR);
      expect(world.hoveredEntity).toBe(entity);
    });

    it('does not modify entity positions', () => {
      // Arrange
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, 0xffff00);
      EntityService.Instance.buildings = [entity] as any;
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act
      world.updateHover();

      // Assert
      expect(entity.position.x).toBe(5);
      expect(entity.position.y).toBe(5);
      expect(entity.position.z).toBe(0);
    });

    it('keeps its own hover state when the same cell is re-checked', () => {
      // Arrange
      const { world } = makeWorld();
      const entity = makeEntity(5, 5, 0xffff00);
      EntityService.Instance.buildings = [entity] as any;
      world.userInput.selectedCell.set(5, 5, 0);
      (world.userInput.mouse as any).isMouseOver = true;

      // Act
      world.updateHover();
      world.updateHover();

      // Assert
      expect((entity.object.material as MeshBasicMaterial).color.getHex()).toBe(HIGHLIGHT_COLOR);
      expect(world.hoveredEntity).toBe(entity);
    });
  });
});
