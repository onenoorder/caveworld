import { Vector3, Texture } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / Plant.test).
import { PlacementService, EntityService, MapService, TextureService, JobService, InventoryService } from '_services/index';
import { IJob } from '_jobs/index';
import { IConstruction } from '_constructions/index';
import { BuildingIds, JobIds, ItemIds } from '_utilities/Enums';

// CAV-021 test design suite PLS: PlacementService joins the coverage pool for
// the first time (ratchet — every touched file at 100% lines/statements/
// functions). Focus: the IsArmed intent query (D3 — the Mouse.Click routing
// seam), plus the surrounding lifecycle the gate demands.

// TextureService double at the singleton boundary — Placement/TempJobPlacement
// construction reads GetTexture and drives the returned texture's offset/
// repeat (atlas cursor), so it must be a real THREE.Texture, not a bare double.
function setupTextureDouble() {
  const fakeTexture = new Texture();
  fakeTexture.dispose = jest.fn();
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    GetDwarfTexture: jest.fn(() => fakeTexture),
  };
  return fakeTexture;
}

function setupServices(scene: any = { add: jest.fn(), remove: jest.fn() }) {
  setupTextureDouble();
  (MapService as any).Instance = {
    CanPlace: jest.fn(() => true),
    CanPlaceDig: jest.fn(() => true),
    CanPlaceStair: jest.fn(() => true),
    CanPlaceDigStart: jest.fn(() => true),
    CanPlaceStairStart: jest.fn(() => true),
    Build: jest.fn(),
    Destroy: jest.fn(),
    Tick: jest.fn(),
  };
  (EntityService as any).Instance = {
    TryAddBuilding: jest.fn(() => true),
    CanPlaceMine: jest.fn(() => true),
    AddJob: jest.fn(),
    AddConstruction: jest.fn(),
    AddDwarf: jest.fn(),
    dwarfs: [],
  };
  // CAV-017: the gate reads world stock through InventoryService — a met
  // default keeps the pre-existing PLS cases on today's flow; the gate suite
  // below re-doubles it per case (shortage, write-API spies).
  (InventoryService as any).Instance = {
    CountWorldStock: jest.fn(() => 999),
    Add: jest.fn(),
    Remove: jest.fn(),
    Transfer: jest.fn(),
    Give: jest.fn(),
    Take: jest.fn(),
    Deposit: jest.fn(),
    Withdraw: jest.fn(),
  };
  // The job-placement path constructs a Construction, whose constructor
  // registers with the (real, queue-only) JobService singleton.
  JobService.Setup();
  PlacementService.Setup(scene as any);
  return PlacementService.Instance;
}

describe('PlacementService.IsArmed (CAV-021 PLS)', () => {
  afterEach(() => {
    PlacementService.Instance?.Destroy();
  });

  it('PLS-01: disarmed at boot — no building and no job selected', () => {
    // Arrange
    const service = setupServices();

    // Act + Assert
    expect(service.IsArmed()).toBe(false);
  });

  it('PLS-02: arming a building tool arms the service', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);

    // Act — PlaceBuilding toggles the preview's buildingId.
    service.PlaceBuilding(BuildingIds.TinyHouse);

    // Assert
    expect(service.IsArmed()).toBe(true);
  });

  it('PLS-03: placing the same building again disarms it (toggle-off)', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    expect(service.IsArmed()).toBe(true);

    // Act — the toolbar click for the armed building disarms.
    service.PlaceBuilding(BuildingIds.TinyHouse);

    // Assert
    expect(service.IsArmed()).toBe(false);
  });

  it('PLS-04: arming a job tool arms the service', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);

    // Act
    service.PlaceJob(JobIds.Dig);

    // Assert
    expect(service.IsArmed()).toBe(true);
  });

  it('PLS-05: switching from a building tool to a job tool keeps it armed', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    expect(service.IsArmed()).toBe(true);

    // Act — a job selection clears the building preview but arms the job.
    service.PlaceJob(JobIds.Dig);

    // Assert
    expect(service.IsArmed()).toBe(true);
    expect(service.placementPreview.jobId).toBe(JobIds.Dig);
    expect(service.placementPreview.buildingId).toBe(0);
  });

  it('PLS-06: Setup replaces the singleton; Destroy disposes preview + temp jobs', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);

    // Act — re-Setup.
    PlacementService.Setup(scene as any);

    // Assert
    expect(PlacementService.Instance).not.toBe(service);

    // Act — Destroy the fresh instance (temp job path included).
    const fresh = PlacementService.Instance;
    fresh.BuildOneTempJobPath(new Vector3(1, 1, 0));
    fresh.Destroy();

    // Assert — the temp placement was removed from the scene and disposed.
    expect(scene.remove).toHaveBeenCalled();
  });

  it('PLS-07: SetPosition drives the preview position while armed (job path)', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);

    // Act — move the cursor; SetPosition canPlace-checks the start cell.
    service.SetPosition(new Vector3(5, 5, 0));

    // Assert
    expect((MapService as any).Instance.CanPlaceDigStart).toHaveBeenCalledWith(new Vector3(5, 5, 0));
    expect(service.placementPreview.position.x).toBe(5.5);
  });

  it('PLS-08: SetPosition drives the preview position while armed (building path)', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);

    // Act
    service.SetPosition(new Vector3(6, 2, 0));

    // Assert
    expect((MapService as any).Instance.CanPlace).toHaveBeenCalled();
  });

  it('PLS-09: TryPlace with a job armed starts the job path', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);
    service.SetPosition(new Vector3(5, 5, 0));

    // Act — first click sets the start position. At the start cell itself no
    // path cells are laid yet (the path spans [start..cursor] once the cursor
    // moves off it).
    service.TryPlace(new Vector3(5, 5, 0));

    // Assert
    expect(service.jobStartPosition).toEqual(new Vector3(5, 5, 0));
    expect(service.tempJobPlacements.length).toBe(0);

    // Act — cursor to a different cell lays the [5..8] dig preview.
    service.SetPosition(new Vector3(8, 5, 0));
    expect(service.tempJobPlacements.length).toBe(4);
    service.TryPlace(new Vector3(8, 5, 0));

    // Assert — job + construction registered, tool disarmed.
    expect((EntityService as any).Instance.AddJob).toHaveBeenCalled();
    expect((EntityService as any).Instance.AddConstruction).toHaveBeenCalled();
    expect(service.IsArmed()).toBe(false);
  });

  it('PLS-10: TryBuild with a building armed builds it through the factory path', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(new Vector3(10, 10, 0));

    // Act
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert — the building was registered through EntityService.
    expect((EntityService as any).Instance.TryAddBuilding).toHaveBeenCalled();
  });

  it('PLS-11: TryBuild when the placement is blocked destroys the building and disarms', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(new Vector3(10, 10, 0));
    (EntityService as any).Instance.TryAddBuilding = jest.fn(() => false);

    // Act
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert — blocked placement toggles the tool off.
    expect(service.IsArmed()).toBe(false);
  });

  it('PLS-12: TryPlace while disarmed is a silent no-op (no selection side effect)', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);

    // Act
    expect(() => service.TryPlace(new Vector3(1, 1, 0))).not.toThrow();

    // Assert — nothing was built, no job registered.
    expect((EntityService as any).Instance.TryAddBuilding).not.toHaveBeenCalled();
    expect((EntityService as any).Instance.AddJob).not.toHaveBeenCalled();
  });

  it('PLS-13: BuildTempJobPath lays dig cells left and right of the start', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);
    service.SetPosition(new Vector3(5, 5, 0));
    service.TryPlace(new Vector3(5, 5, 0)); // start at (5,5)

    // Act — cursor to the right: cells [5..7] on the start row.
    service.BuildTempJobPath(new Vector3(7, 5, 0), JobIds.Dig);

    // Assert
    expect(service.tempJobPlacements.length).toBe(3);

    // Act — cursor to the left of the start: cells [3..5].
    service.BuildTempJobPath(new Vector3(3, 5, 0), JobIds.Dig);

    // Assert
    expect(service.tempJobPlacements.length).toBe(3);
  });

  it('PLS-13b: arming a building while a dig job is active clears the job state', () => {
    // Arrange — a dig start exists with its temp path laid.
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);
    service.SetPosition(new Vector3(5, 5, 0));
    service.TryPlace(new Vector3(5, 5, 0));
    service.SetPosition(new Vector3(7, 5, 0));
    expect(service.jobStartPosition).not.toBeNull();
    expect(service.tempJobPlacements.length).toBeGreaterThan(0);

    // Act — switch to a building tool (the toolbar building path).
    service.PlaceBuilding(BuildingIds.TinyHouse);

    // Assert — jobId cleared, start dropped, temp path removed and reset.
    expect(service.placementPreview.jobId).toBe(0);
    expect(service.jobStartPosition).toBeNull();
    expect(service.tempJobPlacements.length).toBe(0);
    expect(service.IsArmed()).toBe(true);
  });

  it('PLS-14: BuildTempJobPath lays stair cells up and down of the start column', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Stair);
    service.SetPosition(new Vector3(5, 5, 0));
    service.TryPlace(new Vector3(5, 5, 0));

    // Act — cursor below the start: cells [3..5] on the start column.
    service.BuildTempJobPath(new Vector3(5, 3, 0), JobIds.Stair);

    // Assert
    expect(service.tempJobPlacements.length).toBe(3);

    // Act — cursor above: cells [5..7].
    service.BuildTempJobPath(new Vector3(5, 7, 0), JobIds.Stair);

    // Assert
    expect(service.tempJobPlacements.length).toBe(3);
  });

  it('PLS-15: DestroyTempJobPlacements removes every temp cell from the scene', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);
    service.SetPosition(new Vector3(5, 5, 0));
    service.TryPlace(new Vector3(5, 5, 0));
    service.BuildTempJobPath(new Vector3(7, 5, 0), JobIds.Dig);
    const tempCount = service.tempJobPlacements.length;
    expect(tempCount).toBeGreaterThan(0);
    (scene.remove as jest.Mock).mockClear();

    // Act
    service.DestroyTempJobPlacements();

    // Assert
    expect(scene.remove).toHaveBeenCalledTimes(tempCount);
    expect(service.tempJobPlacements.length).toBe(0);
  });

  it('PLS-16: IsMineBuilding classifies the mine id range', () => {
    // Arrange
    const service = setupServices();

    // Act + Assert
    expect(service.IsMineBuilding(BuildingIds.CoalMine)).toBe(true);
    expect(service.IsMineBuilding(BuildingIds.MithrilMine)).toBe(true);
    expect(service.IsMineBuilding(BuildingIds.TinyHouse)).toBe(false);
  });

  it('PLS-17: SetPosition follows the stair preview column (CanPlaceStair branch)', () => {
    // Arrange — a stair start at (5,5).
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Stair);
    service.SetPosition(new Vector3(5, 5, 0));
    service.TryPlace(new Vector3(5, 5, 0));

    // Act — cursor below on the same column: the stair x is clamped to the
    // start column and CanPlaceStair is consulted.
    service.SetPosition(new Vector3(9, 3, 0));

    // Assert
    expect((MapService as any).Instance.CanPlaceStair).toHaveBeenCalledWith(new Vector3(5, 3, 0));
    expect(service.tempJobPlacements.length).toBe(3);
  });

  it('PLS-18: SetPosition re-runs the placement pipeline for a moved cursor', () => {
    // Arrange — the preview stores the centre-adjusted position while the
    // guard compares against the raw cell vector, so two calls with the same
    // cell still re-evaluate (the guard is reference-distinct by design).
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    const first = new Vector3(6, 2, 0);
    service.SetPosition(first);
    (MapService as any).Instance.CanPlace.mockClear();

    // Act — same cell values, fresh vector instance.
    service.SetPosition(new Vector3(6, 2, 0));

    // Assert — the canPlace pipeline re-ran for the (unchanged) cell.
    expect((MapService as any).Instance.CanPlace).toHaveBeenCalledWith(new Vector3(6, 2, 0), 2, 2);
  });

  it('PLS-19: SetPosition of a disarmed tool is a no-op (no canPlace consult)', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);

    // Act
    service.SetPosition(new Vector3(1, 1, 0));

    // Assert — nothing armed: neither map query fired.
    expect((MapService as any).Instance.CanPlace).not.toHaveBeenCalled();
    expect((MapService as any).Instance.CanPlaceDigStart).not.toHaveBeenCalled();
    expect((MapService as any).Instance.CanPlaceStairStart).not.toHaveBeenCalled();
  });

  it('PLS-20: a stair start click consults CanPlaceStairStart (dig/stair start split)', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Stair);
    service.SetPosition(new Vector3(5, 5, 0));

    // Act — moving an armed stair preview before any start click.
    service.SetPosition(new Vector3(6, 5, 0));

    // Assert — the stair-start query ran (not the dig-start one).
    expect((MapService as any).Instance.CanPlaceStairStart).toHaveBeenCalledWith(new Vector3(6, 5, 0));
    expect((MapService as any).Instance.CanPlaceDigStart).not.toHaveBeenCalled();
  });

  it('PLS-21: a blocked second job click resets the tool through PlaceJob', () => {
    // Arrange — start laid; the preview flips unplaceable before the second click.
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);
    service.SetPosition(new Vector3(5, 5, 0));
    service.TryPlace(new Vector3(5, 5, 0));
    service.SetPosition(new Vector3(8, 5, 0));
    service.placementPreview.SetCanPlace(false);

    // Act
    service.TryPlace(new Vector3(8, 5, 0));

    // Assert — the tool resets (job cleared) with nothing registered.
    expect((EntityService as any).Instance.AddJob).not.toHaveBeenCalled();
    expect(service.IsArmed()).toBe(false);
    expect(service.jobStartPosition).toBeNull();
  });

  it('PLS-22: a blocked first job click is a silent no-op (no start recorded)', () => {
    // Arrange — the start cell is unplaceable.
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);
    service.SetPosition(new Vector3(5, 5, 0));
    service.placementPreview.SetCanPlace(false);

    // Act
    service.TryPlace(new Vector3(5, 5, 0));

    // Assert — nothing recorded, tool stays armed for the next click.
    expect(service.jobStartPosition).toBeNull();
    expect(service.tempJobPlacements.length).toBe(0);
    expect(service.IsArmed()).toBe(true);
  });

  it('PLS-23: TryPlace of a disarmed tool is a silent no-op', () => {
    // Arrange
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);

    // Act + Assert
    expect(() => service.TryPlace(new Vector3(1, 1, 0))).not.toThrow();
    expect((EntityService as any).Instance.TryAddBuilding).not.toHaveBeenCalled();
  });

  it('PLS-24: switching buildings with the same tool re-arms the new id (else branch)', () => {
    // Arrange — TinyHouse armed; the toolbar click for SmallHouse hits the
    // building→building switch (neither toggle-off nor MainHouse special case).
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);

    // Act
    service.PlaceBuilding(BuildingIds.SmallHouse);

    // Assert — armed with the new id.
    expect(service.placementPreview.buildingId).toBe(BuildingIds.SmallHouse);
    expect(service.IsArmed()).toBe(true);
  });

  it('PLS-25: switching a job tool resets the armed tool (re-arm required)', () => {
    // Arrange — Dig armed; the toolbar click for Stair hits the reset branch
    // (the preview toggles off for ANY toolbar click while a job is armed —
    // the established master behavior).
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceJob(JobIds.Dig);

    // Act
    service.PlaceJob(JobIds.Stair);

    // Assert — disarmed; a second click on Stair re-arms it.
    expect(service.placementPreview.jobId).toBe(0);
    expect(service.IsArmed()).toBe(false);
        service.PlaceJob(JobIds.Stair);
    expect(service.placementPreview.jobId).toBe(JobIds.Stair);
    expect(service.IsArmed()).toBe(true);
  });
});

// CAV-017 test design suite 3 (T-PS-01..T-PS-11): the TryBuild prerequisite
// gate (architecture D3). Ordering contract (R1): the gate runs AFTER
// BuildingFactory.Build and BEFORE EntityService.TryAddBuilding; refusal
// destroys the factory instance and disarms through the existing
// Destroy + PlaceBuilding arm — never registering the building, never
// creating a construction job (AC-3). The gate is read-only (R2/AC-5): no
// write API on InventoryService is reachable. Requirements resolve from the
// factory instance (name/width/height), so the real TinyHouse (2x2) needs
// Bamboo 20 / Stone 4 per ConstructionGoodsConfig (CAV-041 scaffold rate).
describe('PlacementService.TryBuild prerequisite gate (CAV-017 PS)', () => {
  function inventoryDouble(stock: (item: ItemIds) => number) {
    (InventoryService as any).Instance = {
      CountWorldStock: jest.fn(stock),
      Add: jest.fn(),
      Remove: jest.fn(),
      Transfer: jest.fn(),
      Give: jest.fn(),
      Take: jest.fn(),
      Deposit: jest.fn(),
      Withdraw: jest.fn(),
    };
    return (InventoryService as any).Instance;
  }

  // Installs the inventory double AFTER setupServices — setupServices lays
  // its own met default, and the LAST double installed is the one the gate
  // reads through the live Instance reference. Default stock is ample (the
  // met path); shortage cases pass their own stock function.
  function armAndClick(cell: Vector3 = new Vector3(10, 10, 0), stock: (item: ItemIds) => number = () => 999): any {
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    const inventory = inventoryDouble(stock);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(cell);
    service.TryPlace(cell);
    return inventory;
  }

  it('T-PS-01: requirements met, the building registers through TryAddBuilding (today flow preserved)', () => {
    // Arrange — world stock covers TinyHouse (Bamboo 8, Stone 4).
    inventoryDouble(item => (item === ItemIds.Bamboo ? 21 : item === ItemIds.Stone ? 22 : 0));

    // Act
    armAndClick();

    // Assert
    expect((EntityService as any).Instance.TryAddBuilding).toHaveBeenCalledTimes(1);
    expect((EntityService as any).Instance.AddJob).not.toHaveBeenCalled();
  });

  it('T-PS-02: requirements unmet, TryAddBuilding NOT invoked; refusal disarms the tool (R1)', () => {
    // Act — zero stock (fresh boot before the MainHouse lands).
    armAndClick(new Vector3(10, 10, 0), () => 0);

    // Assert — the refusal arm (existing blocked-placement behavior).
    expect((EntityService as any).Instance.TryAddBuilding).not.toHaveBeenCalled();
    expect(PlacementService.Instance.IsArmed()).toBe(false);
  });

  it('T-PS-03: the evaluation precedes any TryAddBuilding attempt — CountWorldStock is read first (R1 ordering pin)', () => {
    // Arrange — met stock; spies capture the read and the registration.
    const calls: string[] = [];
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    const double = inventoryDouble(() => 999);
    (double.CountWorldStock as jest.Mock).mockImplementation(() => { calls.push('stock-read'); return 999; });
    ((EntityService as any).Instance.TryAddBuilding as jest.Mock).mockImplementation(() => { calls.push('try-add'); return true; });

    // Act
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(new Vector3(10, 10, 0));
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert — the gate reads before the registry is ever consulted.
    expect(calls[0]).toBe('stock-read');
    expect(calls).toContain('try-add');
    expect(calls.indexOf('stock-read')).toBeLessThan(calls.indexOf('try-add'));
  });

  it('T-PS-04: an unmet refusal creates no construction and no job (AC-3: nothing downstream fires)', () => {
    // Act — shortage (Bamboo short).
    armAndClick(new Vector3(10, 10, 0), item => (item === ItemIds.Bamboo ? 2 : item === ItemIds.Stone ? 22 : 0));

    // Assert — EntityService.AddJob/AddConstruction would carry the prep and
    // build registrations; the EntityService double's TryAddBuilding not
    // firing is the pin — no construction flow can start from a refusal.
    expect((EntityService as any).Instance.TryAddBuilding).not.toHaveBeenCalled();
    expect((EntityService as any).Instance.AddJob).not.toHaveBeenCalled();
    expect((EntityService as any).Instance.AddConstruction).not.toHaveBeenCalled();
    expect(PlacementService.Instance.IsArmed()).toBe(false);
  });

  it('T-PS-05: plant placement (Bamboo) passes vacuously — plants are never gated (R5)', () => {
    // Arrange — zero world stock everywhere; [] requirements still place
    // (double installs AFTER setupServices — the gate-read convention).
        const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    inventoryDouble(() => 0);
    service.PlaceBuilding(BuildingIds.Bamboo);
    service.SetPosition(new Vector3(10, 10, 0));
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert — plant placement is never gated: zero requirements evaluate
    // met vacuously and the placement proceeds (R5).
    expect((EntityService as any).Instance.TryAddBuilding).toHaveBeenCalledTimes(1);
  });

  it('T-PS-06: a mine is gated on six Logs — refused at zero stock, placed at six (CAV-029)', () => {
    // Act — zero world stock; the inventory double installs AFTER
    // setupServices (the last Instance is the one the gate reads).
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    inventoryDouble(() => 0);
    service.PlaceBuilding(BuildingIds.CoalMine);
    service.SetPosition(new Vector3(10, 10, 0));
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert — refused: no building registered, tool disarmed (AC-3).
    expect((EntityService as any).Instance.TryAddBuilding).not.toHaveBeenCalled();
    expect(PlacementService.Instance.IsArmed()).toBe(false);

    // Act — six Logs in stock: the gate opens and placement proceeds.
    const service2 = setupServices(scene);
    inventoryDouble(item => (item === ItemIds.Log ? 6 : 0));
    service2.PlaceBuilding(BuildingIds.CoalMine);
    service2.SetPosition(new Vector3(10, 10, 0));
    service2.TryPlace(new Vector3(10, 10, 0));
    expect((EntityService as any).Instance.TryAddBuilding).toHaveBeenCalledTimes(1);
  });

  it('T-PS-07: the fail-safe holds for an unconfigured name — vacuous met, no throw', () => {
    // Arrange — no toolbar id maps to an unconfigured construction name, so
    // the fail-safe is pinned at the exact functions the gate composes: a
    // foreign name resolves to [] and an empty row set evaluates met.
    const { GetBuildingGoodsRequirements } = require('_buildings/inventory/ConstructionGoodsConfig');
    const { EvaluatePrerequisites } = require('_buildings/prerequisites/EvaluatePrerequisites');

    // Act + Assert
    expect(GetBuildingGoodsRequirements('Misthall', 2, 2)).toEqual([]);
    expect(EvaluatePrerequisites(GetBuildingGoodsRequirements('Misthall', 2, 2), () => 0).met).toBe(true);
    expect(() => armAndClick(new Vector3(10, 10, 0), () => 0)).not.toThrow();
  });

  it('T-PS-08: the map-refusal path (TryAddBuilding false) still destroys and disarms — unchanged from today', () => {
    // Arrange — met gate, blocked map.
    inventoryDouble(() => 999);
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(new Vector3(10, 10, 0));
    (EntityService as any).Instance.TryAddBuilding = jest.fn(() => false);

    // Act
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert — the existing refusal arm, now downstream of the gate.
    expect(PlacementService.Instance.IsArmed()).toBe(false);
    expect((EntityService as any).Instance.AddJob).not.toHaveBeenCalled();
  });

  it('T-PS-09: TryPlaceJob (dig) performs no prerequisite evaluation and behaves exactly as before (R6)', () => {
    // Arrange — zero stock everywhere: the job path must not consult it.
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    const double = inventoryDouble(() => 0);
    service.PlaceJob(JobIds.Dig);
    service.SetPosition(new Vector3(5, 5, 0));

    // Act — start + commit the dig path with zero world stock.
    service.TryPlace(new Vector3(5, 5, 0));
    service.SetPosition(new Vector3(8, 5, 0));
    service.TryPlace(new Vector3(8, 5, 0));

    // Assert — the job registered through the untouched path; the gate's
    // stock read never fired (TryBuild was never entered).
    expect((EntityService as any).Instance.AddJob).toHaveBeenCalled();
    expect(double.CountWorldStock).not.toHaveBeenCalled();
  });

  it('T-PS-10: the gate is read-only — no InventoryService write API fires on either path (R2, AC-5)', () => {
    // Arrange — one unmet click, then one met click; the inventory double is
    // (re-)installed after setupServices each time.
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    const unmet = inventoryDouble(() => 0);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(new Vector3(10, 10, 0));

    // Act — unmet refusal, then re-arm with met stock and place.
    service.TryPlace(new Vector3(10, 10, 0));
    inventoryDouble(() => 999);
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(new Vector3(10, 10, 0));
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert — only the reads happened; the write surface is untouched.
    expect(unmet.CountWorldStock).toHaveBeenCalled();
    for (const write of ['Add', 'Remove', 'Transfer', 'Give', 'Take', 'Deposit', 'Withdraw']) {
      expect((InventoryService as any).Instance[write]).not.toHaveBeenCalled();
    }
  });

  it('T-PS-11: race backstop — armed while met, stock drops, the click still refuses (TryBuild re-evaluates live)', () => {
    // Arrange — armed with surplus; the world then drains below the needs.
    let bamboo = 128;
    let stone = 22;
    const scene = { add: jest.fn(), remove: jest.fn() };
    const service = setupServices(scene);
    inventoryDouble(item => {
      if (item === ItemIds.Bamboo) return bamboo;
      if (item === ItemIds.Stone) return stone;
      return 0;
    });
    service.PlaceBuilding(BuildingIds.TinyHouse);
    service.SetPosition(new Vector3(10, 10, 0));

    // Act — the poll window passes and stock moves (transfers out, CAV-023
    // consumption); the click-time check must see the CURRENT world.
    bamboo = 2;
    stone = 1;
    service.TryPlace(new Vector3(10, 10, 0));

    // Assert
    expect((EntityService as any).Instance.TryAddBuilding).not.toHaveBeenCalled();
    expect(service.IsArmed()).toBe(false);
  });
});
