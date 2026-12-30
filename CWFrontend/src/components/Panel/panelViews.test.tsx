import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / InteractionService.test).
import { EntityService, InventoryService } from '_services/index';
import { IBuilding, SlotView, SlotStatus } from '_buildings/index';
import { IDwarf } from '_dwarfs/index';
import { GetBuildingPanelView, GetDwarfPanelView, BuildingPanelView, DwarfPanelView } from './panelViews';
import { ItemIds, DwarfKind } from '_utilities/Enums';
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
