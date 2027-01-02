import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / InteractionService.test).
import { EntityService, InventoryService, JobService } from '_services/index';
import { IBuilding, SlotView, SlotStatus } from '_buildings/index';
import { BambooField, Tree, TreeForest, SmallStorageHouse, CoalMine, IronMine, GoldMine, CrystalMine, MithrilMine } from '_buildings/index';
import { MainHouse } from '_houses/index';
import {
  Woodworks, Stoneworks, Steelworks, Waterworks, ToolFactory,
  CogwheelFactory, FoodFactory, CharcoalBurner, Laboratory, CrystalLoadingstation,
} from '_buildings/factories/index';
import { Factory } from '_buildings/factories/Factory';
import { IDwarf } from '_dwarfs/index';
import { GetBuildingPanelView, GetBuildingWorkers, GetBuildingConstructionGoods, GetDwarfJobTarget, GetDwarfPanelView, SetBuildingOperational, BuildingPanelView, DwarfPanelView } from './panelViews';
import { ItemIds, DwarfKind } from '_utilities/Enums';
import { ProductionJob, BuildingConstructionJob, GoodsPrepJob, BambooHarvestJob, TreeHarvestJob } from '_jobs/index';
import { GetProductionRecipe } from '_buildings/inventory/ProductionRecipes';
import { IHouse } from '_buildings/houses';

// CAV-021 test design suite PVW: the pure view-model mapping — data-in/
// data-out, no React. PVW-06 pins status passthrough (never re-derived),
// PVW-04/05 the dwarf carried mapping + the defensive contract guard.

// Building double: a realistic slot list served through the seam.
function makeBuilding(slots: SlotView[] = [], state = 4): IBuilding {
  return {
    position: new Vector3(0, 0, 0),
    object: {} as any,
    height: 3,
    width: 4,
    name: 'MainHouse',
    door: 1,
    buildProgress: 100,
    state,
    inventory: {} as any,
    GetDoorPosition: () => new Vector3(),
    GetLeftCorner: () => new Vector3(),
    GetRightCorner: () => new Vector3(),
        Build: () => undefined,
    IsBuild: () => true,
    // CAV-043: every IBuilding double must answer the completion question
    // (the projection calls IsFullyBuilt directly — no family branching).
    IsFullyBuilt: () => true,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IBuilding;
}

function stubInventoryService(slots: SlotView[]) {
  (InventoryService as any).Instance = {
    GetBuildingStock: jest.fn(() => slots),
    Give: jest.fn(),
  };
}

function stubEntityService(dwarfs: IDwarf[]) {
  (EntityService as any).Instance = { dwarfs };
}

function makeDwarf(kind: DwarfKind, carriedItem: ItemIds | null, carriedCount: number): IDwarf {
  return {
    position: new Vector3(1, 1, 0),
    object: {} as any,
    height: 1,
    width: 1,
        kind,
    carriedItem,
    carriedCount,
    goal: { GetName: () => 'Idle' } as any,
    job: null,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IDwarf;
}

describe('GetBuildingPanelView (PVW)', () => {
  afterEach(() => {
    (InventoryService as any).Instance = undefined;
  });

  it('PVW-01: projects name, state, and the seam slots in order', () => {
    // Arrange
    const slots: SlotView[] = [
      { itemType: ItemIds.Planks, count: 20, status: SlotStatus.Partial },
      { itemType: null, count: 0, status: SlotStatus.Empty },
    ];
    stubInventoryService(slots);
    const building = makeBuilding(slots, 4);

    // Act
    const view: BuildingPanelView = GetBuildingPanelView(building);

    // Assert
    expect(view.name).toBe('MainHouse');
    expect(view.state).toBe(4);
    expect(view.slots).toBe(slots);
    expect((InventoryService.Instance as any).GetBuildingStock).toHaveBeenCalledWith(building);
  });

  it('PVW-02: a 0-slot building renders no slot rows (plants)', () => {
    // Arrange
    stubInventoryService([]);
    const building = makeBuilding([], 0);
    (building as any).name = 'Bamboo';

    // Act
    const view = GetBuildingPanelView(building);

    // Assert
    expect(view.slots).toEqual([]);
  });

  it('PVW-06: slot status is passed through, never re-derived', () => {
    // Arrange — deliberately inconsistent input: status is what the view
    // consumes; the count is upstream's business (pinned by STS-01).
    const slots: SlotView[] = [
      { itemType: ItemIds.Stone, count: 20, status: SlotStatus.Full },
    ];
    stubInventoryService(slots);

    // Act
    const view = GetBuildingPanelView(makeBuilding(slots, 4));

    // Assert — the view reports exactly what the seam delivered.
    expect(view.slots[0].status).toBe(SlotStatus.Full);
    expect(view.slots[0].count).toBe(20);
  });

  it('PVW-07: projects resident dwarf labels for a house', () => {
    stubInventoryService([]);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    const green = makeDwarf(DwarfKind.GREEN, null, 0);
    stubEntityService([red, green]);
    const house = {
      ...makeBuilding([], 4),
      residence: [red, green],
      limit: 4,
    } as unknown as IHouse;

    const view = GetBuildingPanelView(house);

        expect(view.isHouse).toBe(true);
    expect(view.residents).toEqual(['Red Dwarf #1', 'Green Dwarf #2']);
  });

  it('PVW-07b: a resident absent from the registry renders the kind label without an index suffix', () => {
    // Arrange — the defensive label arm (index < 0 → no #n suffix), the
    // Residents-mapping counterpart of the worker-label guard.
    stubInventoryService([]);
    const listed = makeDwarf(DwarfKind.RED, null, 0);
    const unlisted = makeDwarf(DwarfKind.GREEN, null, 0);
    stubEntityService([listed]); // the green resident is deliberately unlisted
    const house = {
      ...makeBuilding([], 4),
      residence: [listed, unlisted],
      limit: 4,
    } as unknown as IHouse;

    // Act
    const view = GetBuildingPanelView(house);

    // Assert
    expect(view.residents).toEqual(['Red Dwarf #1', 'Green Dwarf']);
  });

  it('PVW-12 (CAV-043): isBuilt mirrors IsFullyBuilt — the view asks, never re-derives', () => {
    // Arrange — REAL family instances: a built mine answers state 6, a
    // mine at the FACTORY state 4 answers false (the CAV-043 bug shape),
    // and a Woodworks at the base state 4 answers true.
    stubInventoryService([]);
    const builtMine = new CoalMine(new Vector3(0, 0, 0));
    builtMine.state = 6;
    const midConstructionMine = new CoalMine(new Vector3(0, 0, 0));
    midConstructionMine.state = 4;
    const builtFactory = new Woodworks(new Vector3(0, 0, 0));
    builtFactory.state = 4;

    // Act
    const mineView = GetBuildingPanelView(builtMine);
    const midView = GetBuildingPanelView(midConstructionMine);
    const factoryView = GetBuildingPanelView(builtFactory);

    // Assert — the projection is the method's answer verbatim, for every
    // family; the panel layer holds no state arithmetic of its own.
    expect(mineView.isBuilt).toBe(true);
    expect(midView.isBuilt).toBe(false);
    expect(factoryView.isBuilt).toBe(true);
  });
});

// A minimal concrete Factory — the abstract base carries the isFactory
// marker (D5), so a tiny subclass proves the inheritance shape (every
// future factory subclass is toggleable without code).
class TestFactory extends Factory {
  constructor() {
    super('Woodworks', new Vector3(0, 0, 0), 3, 5, 1, 16);
  }
}

// CAV-034 suite OGW: the toggle projection (canToggle/isOperational) and
// the single write seam SetBuildingOperational — TC-U1..U7 of the test
// design. Family-based visibility pinned against REAL family instances
// (concrete leaves — no flags to fake), including the inert mine trio;
// non-families prove the negative space (AC6). Real buildings need no
// doubles: construction never touches textures or services.
describe('GetBuildingPanelView toggle projection (CAV-034 OGW)', () => {
  afterEach(() => {
    (InventoryService as any).Instance = undefined;
  });

  it('OGW-01 (TC-U1): every factory-family instance projects canToggle true — family marker, never recipe data', () => {
    // Arrange — all ten concrete factory leaves + a base-Factory subclass.
    stubInventoryService([]);
    const factories: IBuilding[] = [
      new TestFactory(),
      new Woodworks(new Vector3(0, 0, 0)),
      new Stoneworks(new Vector3(0, 0, 0)),
      new Steelworks(new Vector3(0, 0, 0)),
      new Waterworks(new Vector3(0, 0, 0)),
      new ToolFactory(new Vector3(0, 0, 0)),
      new CogwheelFactory(new Vector3(0, 0, 0)),
      new FoodFactory(new Vector3(0, 0, 0)),
      new CharcoalBurner(new Vector3(0, 0, 0)),
      new Laboratory(new Vector3(0, 0, 0)),
      new CrystalLoadingstation(new Vector3(0, 0, 0)),
    ];

    // Act + Assert — the family check is structural (the isFactory marker
    // inherited from the Factory base), so every leaf toggles.
    for (const factory of factories) {
      const view = GetBuildingPanelView(factory);
      expect(view.canToggle).toBe(true);
      expect((factory as any).isFactory).toBe(true);
    }
  });

  it('OGW-02 (TC-U2): all five mines project canToggle true — the inert Gold/Crystal/Mithril trio included', () => {
    // Arrange — productive and inert mines side by side (recipe presence
    // must make NO difference to visibility).
    stubInventoryService([]);
    const mines: IBuilding[] = [
      new CoalMine(new Vector3(0, 0, 0)),
      new IronMine(new Vector3(0, 0, 0)),
      new GoldMine(new Vector3(0, 0, 0)),
      new CrystalMine(new Vector3(0, 0, 0)),
      new MithrilMine(new Vector3(0, 0, 0)),
    ];

    // Act + Assert — family-based, not recipe-based (AC1/AC6).
    for (const mine of mines) {
      const view = GetBuildingPanelView(mine);
      expect(view.canToggle).toBe(true);
      expect((mine as any).isMine).toBe(true);
    }
  });

  it('OGW-03 (TC-U3): house, storage, plant, and tree panels get no toggle — canToggle false (AC6 negative space)', () => {
    // Arrange — one instance per non-family shape.
    stubInventoryService([]);
    const nonFamily: IBuilding[] = [
      new MainHouse(new Vector3(0, 0, 0)),
      new SmallStorageHouse(new Vector3(0, 0, 0)),
      new BambooField(new Vector3(0, 0, 0)),
      new Tree(new Vector3(0, 0, 0)),
    ];

    // Act + Assert — no family marker, no control.
    for (const building of nonFamily) {
      const view = GetBuildingPanelView(building);
      expect(view.canToggle).toBe(false);
      expect((building as any).isMine).toBeUndefined();
      expect((building as any).isFactory).toBeUndefined();
    }
  });

  it('OGW-04 (TC-U4): a fresh building projects isOperational true — the ?? true default read path', () => {
    // Arrange — a factory whose flag was never touched.
    stubInventoryService([]);
    const woodworks = new Woodworks(new Vector3(0, 0, 0));

    // Act
    const view = GetBuildingPanelView(woodworks);

    // Assert — default On (architecture D1).
    expect(view.isOperational).toBe(true);
    expect(woodworks.isOperational).toBe(true);
  });

  it('OGW-05 (TC-U5): SetOperational(false/true) flips the projection both ways (AC2)', () => {
    // Arrange
    stubInventoryService([]);
    const stoneworks = new Stoneworks(new Vector3(0, 0, 0));

    // Act — Off, then On again.
    stoneworks.SetOperational(false);
    const offView = GetBuildingPanelView(stoneworks);
    stoneworks.SetOperational(true);
    const onCreateView = GetBuildingPanelView(stoneworks);

    // Assert
    expect(offView.isOperational).toBe(false);
    expect(onCreateView.isOperational).toBe(true);
  });

  it('OGW-06 (TC-U6): SetBuildingOperational routes through the setter — and no-ops safely without one', () => {
    // Arrange — a spy double (the seam contract: ONE write path) and a
    // contract-less IBuilding double (the defensive read shape mirrored).
    stubInventoryService([]);
    const withSetter = { SetOperational: jest.fn() } as unknown as IBuilding;
    const withoutSetter = { name: 'FutureBuilding' } as unknown as IBuilding;

    // Act
    SetBuildingOperational(withSetter, false);
    expect(() => SetBuildingOperational(withoutSetter, false)).not.toThrow();

    // Assert
    expect(withSetter.SetOperational).toHaveBeenCalledWith(false);
  });

  it('OGW-07 (TC-U7): an under-construction factory still toggles — no build-state filter (UD2)', () => {
    // Arrange — a fresh Woodworks (born state 0, unbuilt).
    stubInventoryService([]);
    const unbuilt = new Woodworks(new Vector3(0, 0, 0));
    expect(unbuilt.state).toBeLessThan(4);

    // Act
    const view = GetBuildingPanelView(unbuilt);

    // Assert — the flag persists and is honored at completion.
    expect(view.canToggle).toBe(true);
  });
});

// CAV-042 suite WPV: the workers + construction-goods projections. REAL
// family instances and REAL jobs (the PVW-12/OGW idiom): rosters fill via
// the Job.AddDwarf idiom (the ProductionJob.test precedent — never
// hand-pushed into job.dwarfs), staging via the job's own Inventory.
// JobService is doubled at the singleton boundary with a plain jobs array —
// the service's public surface; Find/Remove dispatch policy is pinned by
// its own suite.
describe('GetBuildingPanelView workers + construction goods (CAV-042 WPV)', () => {
  function stubJobService(jobs: unknown[]) {
    (JobService as any).Instance = { jobs };
  }

  function stubEntityRegistry(dwarfs: IDwarf[], constructions: unknown[] = []) {
    (EntityService as any).Instance = { dwarfs, constructions };
  }

  afterEach(() => {
    (JobService as any).Instance = undefined;
    (EntityService as any).Instance = undefined;
    (InventoryService as any).Instance = undefined;
  });

  it('WPV-01 (M1): a built factory lists its production worker — AddDwarf roster, Residents label convention', () => {
    // Arrange
    stubInventoryService([]);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    stubEntityRegistry([red]);
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 4;
    const productionJob = new ProductionJob(woodworks, GetProductionRecipe('Woodworks')!);
    productionJob.AddDwarf(red);
    stubJobService([productionJob]);

    // Act
    const view = GetBuildingPanelView(woodworks);

    // Assert — family gate open, label = KIND_LABELS + registry index (R6).
    expect(view.showWorkers).toBe(true);
    expect(view.workers).toEqual(['Red Dwarf #1']);
  });

  it('WPV-02 (M2): a planted BambooField lists every harvester on its BambooHarvestJob in roster order', () => {
    // Arrange — plants hold up to sectionIds.length dwarfs (multi-worker real).
    stubInventoryService([]);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    const blue = makeDwarf(DwarfKind.BLUE, null, 0);
    stubEntityRegistry([red, blue]);
    const field = new BambooField(new Vector3(0, 0, 0));
    field.planted = true;
    const harvestJob = new BambooHarvestJob(field, [1, 2], 1);
    harvestJob.AddDwarf(red);
    harvestJob.AddDwarf(blue);
    stubJobService([harvestJob]);

    // Act
    const view = GetBuildingPanelView(field);

    // Assert
    expect(view.showWorkers).toBe(true);
    expect(view.workers).toEqual(['Red Dwarf #1', 'Blue Dwarf #2']);
  });

  it('WPV-03 (M2b): a planted TreeForest lists its TreeHarvestJob worker', () => {
    // Arrange
    stubInventoryService([]);
    const green = makeDwarf(DwarfKind.GREEN, null, 0);
    stubEntityRegistry([green]);
    const forest = new TreeForest(new Vector3(0, 0, 0));
    forest.planted = true;
    const harvestJob = new TreeHarvestJob(forest, [1], 1);
    harvestJob.AddDwarf(green);
    stubJobService([harvestJob]);

    // Act
    const view = GetBuildingPanelView(forest);

    // Assert
    expect(view.showWorkers).toBe(true);
    expect(view.workers).toEqual(['Green Dwarf #1']);
  });

  it('WPV-04 (M3): a staffed-family building with no matching jobs shows the empty roster, not a hidden section', () => {
    // Arrange — gate open, zero workers: the explicit "No workers" state.
    stubInventoryService([]);
    stubEntityRegistry([]);
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 4;
    stubJobService([]);

    // Act
    const view = GetBuildingPanelView(woodworks);

    // Assert
    expect(view.showWorkers).toBe(true);
    expect(view.workers).toEqual([]);
  });

  it('WPV-05 (M4): under construction, goods project delivered/required/missing per requirement line in requirements order', () => {
    // Arrange — the REAL CAV-040 Woodworks list (16 Planks + 12 Brick), the
    // job-owned staging filled through its Inventory.Add.
    stubInventoryService([]);
    stubEntityRegistry([]);
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 0;
    const buildJob = new BuildingConstructionJob(woodworks);
    buildJob.staging.Add(ItemIds.Planks, 12);
    stubJobService([buildJob]);

    // Act
    const view = GetBuildingPanelView(woodworks);

    // Assert — delivered = CountItem(staging), missing = max(0, req − delivered).
    expect(view.constructionGoods).toEqual([
      { itemName: 'Planks', delivered: 12, required: 16, missing: 4 },
      { itemName: 'Brick', delivered: 0, required: 12, missing: 12 },
    ]);
  });

  it('WPV-06 (M5): scaffold consumption shrinks the Bamboo pair and keeps the missing count stable (AreGoodsStaged byte-mirror)', () => {
    // Arrange — SmallStorageHouse (2×2, tier small): Bamboo line 20 = 4 tier
    // + 16 scaffold (SCAFFOLD_BAMBOO_PER_CELL 4 × 4 cells), Stone 4. Partial
    // staging so missing > 0 on both sides of the flip.
    stubInventoryService([]);
    stubEntityRegistry([]);
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.state = 0;
    const buildJob = new BuildingConstructionJob(storage);
    buildJob.staging.Add(ItemIds.Bamboo, 18);
    buildJob.staging.Add(ItemIds.Stone, 2);
    stubJobService([buildJob]);

    // Act — consume exactly the scaffold share, then re-project (the poll).
    const before = GetBuildingConstructionGoods(storage);
    buildJob.ConsumeScaffoldGoods();
    const after = GetBuildingConstructionGoods(storage);

    // Assert — 18/20 missing 2 → 2/4 missing 2: both numbers shrink, the
    // displayed MISSING COUNT never moves (UX flow F7); over-delivery
    // (20 staged vs required 4) clamps missing to 0, never negative.
    expect(before).toEqual([
      { itemName: 'Bamboo', delivered: 18, required: 20, missing: 2 },
      { itemName: 'Stone', delivered: 2, required: 4, missing: 2 },
    ]);
    expect(after).toEqual([
      { itemName: 'Bamboo', delivered: 2, required: 4, missing: 2 },
      { itemName: 'Stone', delivered: 2, required: 4, missing: 2 },
    ]);
  });

  it('WPV-07 (M6): a built building returns null goods even while its construction job lingers in the queue', () => {
    // Arrange
    stubInventoryService([]);
    stubEntityRegistry([]);
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 0;
    stubJobService([new BuildingConstructionJob(woodworks)]);
    expect(GetBuildingConstructionGoods(woodworks)).not.toBeNull();

    // Act — completion flips IsFullyBuilt; the queue is not swept instantly.
    woodworks.state = 4;
    const view = GetBuildingPanelView(woodworks);

    // Assert — the section disappears the moment the building answers built.
    expect(view.constructionGoods).toBeNull();
  });

  it('WPV-08 (M7): goods lookup covers both paths — no job anywhere → null; job reachable via the constructions fallback → projected', () => {
    // Arrange (a) — the queue is empty and the registry holds nothing.
    stubInventoryService([]);
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 0;
    stubJobService([]);
    stubEntityRegistry([]);

    // Act + Assert (a)
    expect(GetBuildingConstructionGoods(woodworks)).toBeNull();

    // Arrange (b) — the job lives only on a construction marker (the
    // GetDwarfJobTarget fallback precedent).
    const buildJob = new BuildingConstructionJob(woodworks);
    buildJob.staging.Add(ItemIds.Planks, 16);
    stubEntityRegistry([], [{ job: buildJob }]);

    // Act + Assert (b)
    expect(GetBuildingConstructionGoods(woodworks)).toEqual([
      { itemName: 'Planks', delivered: 16, required: 16, missing: 0 },
      { itemName: 'Brick', delivered: 0, required: 12, missing: 12 },
    ]);
  });

  it('WPV-09 (M8): zero-requirement sites project no goods section — plant under construction', () => {
    // Arrange — plants resolve to zero requirements (unconfigured names);
    // the gate is vacuous and the section stays absent.
    stubInventoryService([]);
    stubEntityRegistry([]);
    const field = new BambooField(new Vector3(0, 0, 0));
    field.state = 0;
    stubJobService([new BuildingConstructionJob(field)]);

    // Act
    const view = GetBuildingPanelView(field);

    // Assert
    expect(view.constructionGoods).toBeNull();
  });

  it('WPV-10 (M9): construction and prep jobs targeting the site leak no workers (marker exclusion, R2)', () => {
    // Arrange — the site is targeted by its BuildingConstructionJob, its
    // GoodsPrepJob, and its ProductionJob; only the production roster counts.
    stubInventoryService([]);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    const scaffoldHand = makeDwarf(DwarfKind.BLUE, null, 0);
    stubEntityRegistry([red, scaffoldHand]);
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 0;
    const buildJob = new BuildingConstructionJob(woodworks);
    buildJob.AddDwarf(scaffoldHand); // a builder on the site — out of scope
    const prepJob = new GoodsPrepJob(buildJob);
    prepJob.AddDwarf(scaffoldHand); // a hauler on the same site — out of scope
    const productionJob = new ProductionJob(woodworks, GetProductionRecipe('Woodworks')!);
    productionJob.AddDwarf(red);
    stubJobService([buildJob, prepJob, productionJob]);

    // Act
    const view = GetBuildingPanelView(woodworks);

    // Assert — builders/scaffolders never enter the Workers section.
    expect(view.workers).toEqual(['Red Dwarf #1']);
  });

  it('WPV-11 (M10): family gates — planting-phase plant hidden, built mine included (decision c), storage and house excluded', () => {
    // Arrange
    stubInventoryService([]);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    stubEntityRegistry([red]);
    const growingField = new BambooField(new Vector3(0, 0, 0)); // planted = false
    const mine = new CoalMine(new Vector3(0, 0, 0));
    mine.state = 6;
    const mineJob = new ProductionJob(mine, {} as any);
    mineJob.AddDwarf(red);
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    const house = new MainHouse(new Vector3(0, 0, 0));
    stubJobService([mineJob]);

    // Act
    const plantingView = GetBuildingPanelView(growingField);
    const mineView = GetBuildingPanelView(mine);
    const storageView = GetBuildingPanelView(storage);
    const houseView = GetBuildingPanelView(house);

    // Assert — planting stays hidden (decision a); mines show their worker
    // (refinement decision c); non-families keep the section off and the
    // house Residents rows untouched.
    expect(plantingView.showWorkers).toBe(false);
    expect(mineView.showWorkers).toBe(true);
    expect(mineView.workers).toEqual(['Red Dwarf #1']);
    expect(storageView.showWorkers).toBe(false);
    expect(houseView.showWorkers).toBe(false);
    expect(houseView.isHouse).toBe(true);
  });

  it('WPV-12 (M11): worker labels follow registry order, never roster order', () => {
    // Arrange — roster [red, blue] but registry [blue, red]: #n is the
    // registry index + 1 (the Residents convention), so roster reshuffles
    // cannot drift the labels.
    stubInventoryService([]);
    const blue = makeDwarf(DwarfKind.BLUE, null, 0);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    stubEntityRegistry([blue, red]);
    const forest = new TreeForest(new Vector3(0, 0, 0));
    forest.planted = true;
    const harvestJob = new TreeHarvestJob(forest, [1], 1);
    harvestJob.AddDwarf(red);
    harvestJob.AddDwarf(blue);
    stubJobService([harvestJob]);

    // Act
    const view = GetBuildingPanelView(forest);

    // Assert
    expect(view.workers).toEqual(['Red Dwarf #2', 'Blue Dwarf #1']);
  });

  it('WPV-13 (M12): two matching jobs concatenate their labels in scan order — stable across polls', () => {
    // Arrange
    stubInventoryService([]);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    const green = makeDwarf(DwarfKind.GREEN, null, 0);
    stubEntityRegistry([red, green]);
    const forest = new TreeForest(new Vector3(0, 0, 0));
    forest.planted = true;
    const first = new TreeHarvestJob(forest, [1], 1);
    first.AddDwarf(red);
    const second = new TreeHarvestJob(forest, [2], 2);
    second.AddDwarf(green);
    stubJobService([first, second]);

    // Act
    const view = GetBuildingPanelView(forest);

    // Assert — jobs order, then roster order; dedupe would collapse a dwarf
    // assigned to both, order alone is deterministic (UX F2).
    expect(view.workers).toEqual(['Red Dwarf #1', 'Green Dwarf #2']);
  });

  it('WPV-15: a dwarf assigned to two matching jobs renders once — the dedupe arm', () => {
    // Arrange — the same physical dwarf on both harvest jobs of one forest.
    stubInventoryService([]);
    const red = makeDwarf(DwarfKind.RED, null, 0);
    stubEntityRegistry([red]);
    const forest = new TreeForest(new Vector3(0, 0, 0));
    forest.planted = true;
    const first = new TreeHarvestJob(forest, [1], 1);
    first.AddDwarf(red);
    const second = new TreeHarvestJob(forest, [2], 2);
    second.AddDwarf(red);
    stubJobService([first, second]);

    // Act
    const view = GetBuildingPanelView(forest);

    // Assert — one physical dwarf, one row.
    expect(view.workers).toEqual(['Red Dwarf #1']);
  });

  it('WPV-14 (R7): an unset JobService contributes no candidates — the pre-boot defensive reads', () => {
    // Arrange — the panel can derive before JobService.Setup.
    stubInventoryService([]);
    stubEntityRegistry([]);
    (JobService as any).Instance = undefined;
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 0;

    // Act + Assert
    expect(GetBuildingWorkers(woodworks)).toEqual([]);
    expect(GetBuildingConstructionGoods(woodworks)).toBeNull();
  });
});

describe('GetDwarfPanelView (PVW)', () => {
  afterEach(() => {
    (EntityService as any).Instance = undefined;
  });

  it('PVW-03: maps kind, kind label, and registry index', () => {
    // Arrange
    const red = makeDwarf(DwarfKind.RED, ItemIds.Stone, 3);
    const green = makeDwarf(DwarfKind.GREEN, null, 0);
    const blue = makeDwarf(DwarfKind.BLUE, ItemIds.Planks, 6);
    stubEntityService([red, green, blue]);

    // Act
    const view: DwarfPanelView = GetDwarfPanelView(green);

    // Assert
    expect(view.kind).toBe(DwarfKind.GREEN);
    expect(view.kindLabel).toBe('Green Dwarf');
    expect(view.index).toBe(1);
  });

  it('PVW-04: carried goods map from the CAV-019 contract', () => {
    // Arrange
    const dwarf = makeDwarf(DwarfKind.RED, ItemIds.Stone, 3);
    stubEntityService([dwarf]);

    // Act
    const view = GetDwarfPanelView(dwarf);

    // Assert
    expect(view.hasCarriedContract).toBe(true);
    expect(view.carriedItem).toBe(ItemIds.Stone);
    expect(view.carriedCount).toBe(3);
  });

  it('PVW-05: the empty-handed shape maps when the contract is absent (defensive D6)', () => {
    // Arrange — a dwarf double missing the carried fields entirely.
    const contractless = {
      position: new Vector3(1, 1, 0),
      object: {},
      height: 1,
      width: 1,
      kind: DwarfKind.BLUE,
      BuildObject: () => ({}),
      Destroy: () => undefined,
      Tick: () => undefined,
    } as unknown as IDwarf;
    stubEntityService([contractless]);

    // Act
    const view = GetDwarfPanelView(contractless);

    // Assert — the empty-handed data shape; never parallel invented fields.
    expect(view.hasCarriedContract).toBe(false);
    expect(view.carriedItem).toBeNull();
    expect(view.carriedCount).toBe(0);
  });

    it('PVW-08: projects the dwarf home name', () => {
    const dwarf = makeDwarf(DwarfKind.BLUE, null, 0);
    const home = { name: 'SmallHouse' } as any;
    (dwarf as any).home = home;
    stubEntityService([dwarf]);

    const view = GetDwarfPanelView(dwarf);

    expect(view.homeName).toBe('SmallHouse');
  });

  it('PVW-09: goal label maps from IGoal.GetName() passthrough (CAV-033)', () => {
    // Arrange — a dwarf in a dig goal; the label defers to the goal itself
    // (CompositeGoal.GetName already unwinds the sub-goal stack upstream).
    const dwarf = makeDwarf(DwarfKind.RED, null, 0);
    (dwarf as any).goal = { GetName: () => 'Dig Down' } as any;
    stubEntityService([dwarf]);

    // Act
    const view = GetDwarfPanelView(dwarf);

    // Assert — pass-through, never re-derived: the exact name the seam serves.
    expect(view.goalLabel).toBe('Dig Down');
  });

  it('PVW-11: goal label prefers the full composite goal path', () => {
    const dwarf = makeDwarf(DwarfKind.RED, null, 0);
    (dwarf as any).goal = {
      GetName: () => 'WalkLeft',
      GetGoalPath: () => 'Construction > Hauling > WalkLeft',
    };
    stubEntityService([dwarf]);

    const view = GetDwarfPanelView(dwarf);

    expect(view.goalLabel).toBe('Construction > Hauling > WalkLeft');
  });

  it('PVW-13 (CAV-042 repair): GetDwarfJobTarget falls back to the building at the job position, else null', () => {
    // Arrange — a job carrying no target props (dig-shaped double) and no
    // construction marker: only the registry-position fallback can resolve.
    // The branch lost its suite in an earlier test refactor; restored while
    // this file is in the changed-files coverage gate.
    stubInventoryService([]);
    const dwarf = makeDwarf(DwarfKind.RED, null, 0);
    (dwarf as any).job = { name: 'Dig', position: new Vector3(3, 4, 0) };
    const target = makeBuilding([]);
    (target as any).position = new Vector3(3, 4, 0);
    (EntityService as any).Instance = { dwarfs: [], constructions: [], buildings: [target] };

    // Act + Assert — the x/y position match resolves the building.
    expect(GetDwarfJobTarget(dwarf)).toBe(target);

    // Act + Assert — an empty registry falls through to the null tail.
    (EntityService as any).Instance = { dwarfs: [], constructions: [], buildings: [] };
    expect(GetDwarfJobTarget(dwarf)).toBeNull();
  });

  it('PVW-13b: a dwarf with no job maps to a null target', () => {
    // Arrange — the null-job tail of GetDwarfJobTarget.
    stubInventoryService([]);
    const idle = makeDwarf(DwarfKind.RED, null, 0);
    stubEntityService([]);

    // Act + Assert
    expect(GetDwarfJobTarget(idle)).toBeNull();
  });

  it('PVW-10: job label maps from IJob.name; a null job maps to None (CAV-033)', () => {
    // Arrange — same dwarf shape, two states: assigned vs idle.
    const busy = makeDwarf(DwarfKind.GREEN, null, 0);
    (busy as any).job = { name: 'TinyHouse' } as any;
    const idle = makeDwarf(DwarfKind.GREEN, null, 0);
    stubEntityService([busy, idle]);

    // Act
    const busyView = GetDwarfPanelView(busy);
    const idleView = GetDwarfPanelView(idle);

    // Assert — the job name verbatim; the explicit idle fallback.
    expect(busyView.jobLabel).toBe('TinyHouse');
    expect(idleView.jobLabel).toBe('None');
  });
});
