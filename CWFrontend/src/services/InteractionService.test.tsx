import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / Plant.test).
import { InteractionService, ClassifyEntity, EntityService, InventoryService, TextureService } from '_services/index';
import { IBuilding } from '_buildings/index';
import { IDwarf, RedDwarf } from '_dwarfs/index';
import { IEntity } from '_entities/index';
import { SlotView, SlotStatus, STACK_SIZE_LIMIT } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';
import { MainHouse } from '_houses/index';

// CAV-021 test design suite INT: InteractionService — the selection state
// owner. Click→query (D1), classification (D2), listener + reticle lifecycle
// (D5/D7), Setup/Destroy semantics.

// The reticle is a Three.js mesh wrapper (jest allow-list); the service owns
// only the policy — mock the wrapper at the module boundary, never Three.js.
jest.mock('_entities/SelectionReticle', () => ({
  AttachReticle: jest.fn(),
  DetachReticle: jest.fn(),
}));

import { AttachReticle, DetachReticle } from '_entities/SelectionReticle';

// A fake handle shape; the service treats handles as opaque.
const makeHandle = (owner: IEntity) => ({ mesh: { isReticle: true }, owner });

function setup(): InteractionService {
  InteractionService.Setup();
  (AttachReticle as jest.Mock).mockImplementation((entity: IEntity) => makeHandle(entity));
  (AttachReticle as jest.Mock).mockClear();
  (DetachReticle as jest.Mock).mockClear();
  return InteractionService.Instance;
}

// Plain entity doubles — the service reads entity shape, not class.
function makeBuilding(x: number, y: number): IBuilding {
  return {
    position: new Vector3(x, y, 0),
    object: {} as any,
    height: 3,
    width: 4,
    name: 'MainHouse',
    door: 1,
    buildProgress: 100,
    state: 4,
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

function makeDwarf(x: number, y: number): IDwarf {
  return {
    position: new Vector3(x, y, 0),
    object: {} as any,
    height: 1,
    width: 1,
    kind: 'red',
    carriedItem: ItemIds.Stone,
    carriedCount: 3,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IDwarf;
}

function makeStair(x: number, y: number): IEntity {
  return {
    position: new Vector3(x, y, 0),
    object: {} as any,
    height: 1,
    width: 1,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
  } as IEntity;
}

// EntityService double at the singleton boundary (established pattern).
function stubEntityService(entity: IEntity | null, dwarfs: IDwarf[] = []) {
  (EntityService as any).Instance = {
    GetEntityAtPosition: jest.fn(() => entity),
    dwarfs,
  };
}

describe('ClassifyEntity (D2)', () => {
  it('classifies an entity with inventory as a building', () => {
    expect(ClassifyEntity(makeBuilding(0, 0))).toBe('building');
  });

  it('classifies an entity with kind as a dwarf', () => {
    expect(ClassifyEntity(makeDwarf(0, 0))).toBe('dwarf');
  });

  it('classifies a construction marker as a selectable job', () => {
    const marker = { ...makeStair(3, 3), job: { name: 'Dig' } } as IEntity;

    expect(ClassifyEntity(marker)).toBe('job');
  });

  it('classifies anything else as other', () => {
    expect(ClassifyEntity(makeStair(0, 0))).toBe('other');
  });

  it('INT-19: an entity carrying both markers classifies as a building (structural order)', () => {
    // Arrange — 'inventory' wins by check order; dwarfs are pinned slotless
    // (CAV-019 DWF-01/02), so this overlap is a hypothetical that documents
    // the precedence rather than a reachable state.
    const both = makeDwarf(0, 0);
    (both as any).inventory = {};

    // Act + Assert
    expect(ClassifyEntity(both)).toBe('building');
  });
});

describe('InteractionService (INT)', () => {
  afterEach(() => {
    InteractionService.Instance.Destroy();
    (EntityService as any).Instance = undefined;
  });

  it('INT-01: Setup creates a fresh singleton with no selection', () => {
    // Arrange + Act
    const first = setup();

    // Assert
    expect(InteractionService.Instance).toBe(first);
    expect(first.selectedEntity).toBeNull();

    // Act — re-Setup replaces the singleton with a fresh instance.
    InteractionService.Setup();

    // Assert
    expect(InteractionService.Instance).not.toBe(first);
    expect(InteractionService.Instance.selectedEntity).toBeNull();
  });

  it('INT-02: TryInteract selects the entity at the position', () => {
    // Arrange
    const service = setup();
    const building = makeBuilding(5, 5);
    stubEntityService(building);

    // Act
    const result = service.TryInteract(new Vector3(6, 6, 0));

    // Assert — the query delegated to EntityService exactly once, with the
    // click position (D1: thin wrapper, no re-implementation).
    expect(result).toBe(true);
    expect(service.selectedEntity).toBe(building);
    expect((EntityService.Instance as any).GetEntityAtPosition).toHaveBeenCalledTimes(1);
    expect((EntityService.Instance as any).GetEntityAtPosition).toHaveBeenCalledWith(new Vector3(6, 6, 0));
  });

  it('selects a construction marker returned by the entity lookup', () => {
    const service = setup();
    const marker = { ...makeStair(3, 3), job: { name: 'Dig' } } as IEntity;
    stubEntityService(marker);

    expect(service.TryInteract(new Vector3(3, 3, 0))).toBe(true);
    expect(service.selectedEntity).toBe(marker);
    expect(AttachReticle).toHaveBeenCalledWith(marker);
  });

  it('INT-03: TryInteract on empty ground deselects and returns false', () => {
    // Arrange — a selection exists first.
    const service = setup();
    stubEntityService(makeBuilding(0, 0));
    service.Select(makeBuilding(0, 0));
    stubEntityService(null);

    // Act
    const result = service.TryInteract(new Vector3(100, 100, 0));

    // Assert
    expect(result).toBe(false);
    expect(service.selectedEntity).toBeNull();
  });

  it('INT-04: TryInteract on a stair (other) deselects — stairs stay hover-only', () => {
    // Arrange
    const service = setup();
    stubEntityService(makeBuilding(0, 0));
    service.Select(makeBuilding(0, 0));
    stubEntityService(makeStair(3, 3));

    // Act
    const result = service.TryInteract(new Vector3(3, 3, 0));

    // Assert
    expect(result).toBe(false);
    expect(service.selectedEntity).toBeNull();
  });

  it('INT-05: re-Select of the same entity is a no-op — no event, no reticle churn', () => {
    // Arrange
    const service = setup();
    const building = makeBuilding(0, 0);
    const listener = jest.fn();
    service.RegisterSelectionListener(listener);
    service.Select(building);
    (AttachReticle as jest.Mock).mockClear();
    listener.mockClear();

    // Act
    service.Select(building);

    // Assert
    expect(AttachReticle).not.toHaveBeenCalled();
    expect(DetachReticle).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    expect(service.selectedEntity).toBe(building);
  });

  it('INT-06: selecting a different entity detaches the old reticle, attaches the new, notifies', () => {
    // Arrange
    const service = setup();
    const first = makeBuilding(0, 0);
    const second = makeDwarf(1, 1);
    const listener = jest.fn();
    service.RegisterSelectionListener(listener);
    service.Select(first);

    // Act
    service.Select(second);

    // Assert — swap: one detach, one attach, listeners got the new entity.
    expect(DetachReticle).toHaveBeenCalledTimes(1);
    expect(DetachReticle).toHaveBeenCalledWith(makeHandle(first));
    expect(AttachReticle).toHaveBeenCalledTimes(2);
    expect(AttachReticle).toHaveBeenLastCalledWith(second);
    expect(service.selectedEntity).toBe(second);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(second);
  });

  it('INT-07: Deselect removes the reticle and notifies null', () => {
    // Arrange
    const service = setup();
    const building = makeBuilding(0, 0);
    const listener = jest.fn();
    service.RegisterSelectionListener(listener);
    service.Select(building);

    // Act
    service.Deselect();

    // Assert
    expect(DetachReticle).toHaveBeenCalledTimes(1);
    expect(DetachReticle).toHaveBeenCalledWith(makeHandle(building));
    expect(service.selectedEntity).toBeNull();
    expect(listener).toHaveBeenLastCalledWith(null);
  });

  it('INT-08: Deselect with nothing selected is a no-op — no event, no detach', () => {
    // Arrange
    const service = setup();
    const listener = jest.fn();
    service.RegisterSelectionListener(listener);

    // Act
    service.Deselect();

    // Assert
    expect(listener).not.toHaveBeenCalled();
    expect(DetachReticle).not.toHaveBeenCalled();
  });

  it('INT-09: RegisterSelectionListener unsubscribes on the returned closure', () => {
    // Arrange
    const service = setup();
    const listener = jest.fn();
    const unsubscribe = service.RegisterSelectionListener(listener);

    // Act
    unsubscribe();
    service.Select(makeBuilding(0, 0));

    // Assert
    expect(listener).not.toHaveBeenCalled();
  });

  it('INT-09b: a duplicate subscription unsubscribes once and stays subscribed', () => {
    // Arrange
    const service = setup();
    const listener = jest.fn();
    service.RegisterSelectionListener(listener);
    const unsubscribe = service.RegisterSelectionListener(listener);

    // Act
    unsubscribe();
    service.Select(makeBuilding(0, 0));

    // Assert — one registration remains: exactly one notification.
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('INT-10: Destroy clears the selection, detaches, and drops every listener', () => {
    // Arrange
    const service = setup();
    const building = makeBuilding(0, 0);
    const listener = jest.fn();
    service.RegisterSelectionListener(listener);
    service.Select(building);
    (DetachReticle as jest.Mock).mockClear();

    // Act
    service.Destroy();

    // Assert
    expect(DetachReticle).toHaveBeenCalledTimes(1);
    expect(service.selectedEntity).toBeNull();

    // A re-subscribed post-destroy listener still works (hot-reload path).
    const postDestroy = jest.fn();
    service.RegisterSelectionListener(postDestroy);
    service.Select(makeBuilding(2, 2));
    expect(postDestroy).toHaveBeenCalledTimes(1);
  });

  it('INT-11: a listener on the old instance never fires after re-Setup', () => {
    // Arrange
    const service = setup();
    const staleListener = jest.fn();
    service.RegisterSelectionListener(staleListener);

    // Act — re-Setup replaces the singleton (World hot-reload path).
    InteractionService.Setup();
    const newListener = jest.fn();
    InteractionService.Instance.RegisterSelectionListener(newListener);
    InteractionService.Instance.Select(makeBuilding(3, 3));

    // Assert — the stale subscriber is gone with the old instance.
    expect(staleListener).not.toHaveBeenCalled();
    expect(newListener).toHaveBeenCalledTimes(1);
  });
});

// The two read seams the panel consumes (seam-contract companions to the
// unit suites in components/Panel). Real entities, real InventoryService —
// no Three.js rendering is involved.
describe('selection read seams (real entities)', () => {
  beforeAll(() => {
    (TextureService as any).Instance = {
      Destroy: jest.fn(),
      GetTexture: jest.fn(() => ({ dispose: jest.fn() })),
      GetBuildingTexture: jest.fn(() => ({ dispose: jest.fn() })),
      GetBuildingTextureWithState: jest.fn(() => ({ dispose: jest.fn() })),
      GetDwarfTexture: jest.fn(() => ({ dispose: jest.fn() })),
    };
  });

  it('serves MainHouse stock through InventoryService.GetBuildingStock', () => {
    // Arrange — a real MainHouse: born state 4 with 10 slots (slot-config
    // table); the CAV-024 boot call applies the configured starter materials.
    InventoryService.Setup();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    InventoryService.Instance.ApplyStartingGoods(mainHouse);

    // Act
    const stock: SlotView[] = InventoryService.Instance.GetBuildingStock(mainHouse);

    // Assert
    expect(stock.length).toBe(10);
    expect(stock[0]).toEqual({ itemType: ItemIds.Bamboo, count: 64, status: SlotStatus.Full });
    expect(stock[1]).toEqual({ itemType: ItemIds.Bamboo, count: 64, status: SlotStatus.Full });
    expect(stock[2]).toEqual({ itemType: ItemIds.Stone, count: 32, status: SlotStatus.Partial });
    expect(stock[3]).toEqual({ itemType: ItemIds.Log, count: 64, status: SlotStatus.Full });
    expect(stock[4]).toEqual({ itemType: ItemIds.Planks, count: 40, status: SlotStatus.Partial });
    expect(stock[9]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
  });

  it('reads the CAV-019 carried contract off a real RedDwarf', () => {
    // Arrange — a real dwarf: carriedItem null / carriedCount 0 at spawn,
    // then seeded with 3 Stone through the InventoryService writer.
    InventoryService.Setup();
    const dwarf = new RedDwarf(new Vector3(0, 0, 0), null);
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);

    // Act
    InventoryService.Instance.Give(dwarf, ItemIds.Stone, 3);

    // Assert
    expect(dwarf.carriedItem).toBe(ItemIds.Stone);
    expect(dwarf.carriedCount).toBe(3);
  });
});
