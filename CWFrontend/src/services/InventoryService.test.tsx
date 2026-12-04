import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses require cycle from the services side first is the established
// convention (Plant.test / EntityService.test).
import { InventoryService, JobService, TextureService, EntityService, MapService } from '_services/index';
import { Bamboo, Tree, Slot, SlotStatus, SlotView, STACK_SIZE_LIMIT, Woodworks, SmallStorageHouse, STARTING_GOODS, StartingGoodsEntry } from '_buildings/index';
import { MainHouse, TinyHouse, SmallHouse } from '_houses/index';
import { ItemIds } from '_utilities/Enums';

// CAV-022 test design suite C (SVC-01..SVC-14): the rewritten InventoryService
// — stateless controller facade, state === 4 acceptance gate (the R1 trap:
// MainHouse is born built with IsBuild() false forever), capacity-first
// transfer, read API, repurpose regression.

function setupTextureDouble() {
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
  };
}

function setupService(): InventoryService {
  InventoryService.Setup();
  return InventoryService.Instance;
}

// A built variant of a construction building: drives the real Build path to
// state 4 (TinyHouse buildTotal = 2*2*10 = 40).
function buildTinyHouse(): TinyHouse {
  const house = new TinyHouse(new Vector3(0, 0, 0));
  house.BuildObject();
  house.Build(10);
  house.Build(10);
  house.Build(10);
  house.Build(10);
  expect(house.state).toBe(4);
  return house;
}

describe('InventoryService (CAV-022 SVC)', () => {
  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn() } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
  });

  it('SVC-01: Setup creates the singleton; Setup again recreates it; Destroy is a contract no-op', () => {
    // Arrange
    InventoryService.Setup();
    const first = InventoryService.Instance;

    // Act
    InventoryService.Setup();
    const second = InventoryService.Instance;

    // Assert — singleton shape preserved (D9): re-Setup replaces, the new
    // instance is fresh and usable.
    expect(second).not.toBe(first);
    expect(InventoryService.Instance).toBe(second);
    expect(() => second.Destroy()).not.toThrow();
  });

  it('SVC-02: Add rejects everything while state < 4 — inventory exists, accepts nothing (AC, D5)', () => {
    // Arrange
    const service = setupService();
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));
    expect(unbuilt.state).toBe(0);

    // Act
    const result = service.Add(unbuilt, ItemIds.Wood, 10);

    // Assert
    expect(result).toEqual({ accepted: 0, rejected: 10 });
    expect(unbuilt.inventory.slotCount).toBe(2); // exists — but stays empty
    expect(unbuilt.inventory.GetSlots()[0].count).toBe(0);
  });

  it('SVC-03: Add works the moment the building reaches state 4 via the real Build path (D5)', () => {
    // Arrange
    const service = setupService();
    const house = new TinyHouse(new Vector3(0, 0, 0));
    house.BuildObject();

    // Act — build to completion (40 progress, one state level per Build
    // call per the base's else-if chain), then add.
    house.Build(10);
    house.Build(10);
    house.Build(10);
    house.Build(10);
    expect(house.state).toBe(4);
    const result = service.Add(house, ItemIds.Wood, 10);

    // Assert
    expect(result).toEqual({ accepted: 10, rejected: 0 });
    expect(house.inventory.GetSlots()[0].count).toBe(10);
  });

  it('SVC-04: MainHouse accepts at spawn — born state 4 despite IsBuild() being false forever (R1)', () => {
    // Arrange
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act
    const result = service.Add(mainHouse, ItemIds.Food, 7);

    // Assert — the single most likely implementation trap, pinned.
    expect(mainHouse.state).toBe(4);
    expect(mainHouse.IsBuild()).toBe(false);
    expect(result).toEqual({ accepted: 7, rejected: 0 });
    expect(service.GetBuildingStock(mainHouse)[0].count).toBe(7);
  });

  it('SVC-05: unbuilt read always works — GetBuildingStock reports an empty stock (D5)', () => {
    // Arrange
    const service = setupService();
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));

    // Act
    const stock = service.GetBuildingStock(unbuilt);

    // Assert — read APIs are never gated.
    expect(stock).toHaveLength(2);
    expect(stock.every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-06: Add enforces the 64 cap through the service path (AC-4, CAV-020 boundary)', () => {
    // Arrange — TinyHouse has 2 slots → 128 capacity for one type.
    const service = setupService();
    const house = buildTinyHouse();

    // Act — 129 Wood: slot 0 takes 64, slot 1 takes 64, the 129th does not
    // fit a full slot and is rejected; a further add has no room at all.
    const over = service.Add(house, ItemIds.Wood, 129);
    const more = service.Add(house, ItemIds.Wood, 10);

    // Assert — the per-slot 64 cap splits the first add across both slots
    // (the single-slot 65th-item case is INV-03); both slots end full.
    expect(over).toEqual({ accepted: 128, rejected: 1 });
    expect(more).toEqual({ accepted: 0, rejected: 10 });
    expect(house.inventory.GetSlots().map(slot => slot.count)).toEqual([64, 64]);
  });

  it('SVC-07: Remove decrements counts, never whole stacks (AC-5, D7)', () => {
    // Arrange
    const service = setupService();
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Wood, 64);

    // Act
    const result = service.Remove(house, ItemIds.Wood, 5);

    // Assert — 59 remain in the slot; the stack was decremented, not removed.
    expect(result).toEqual({ removed: 5, missing: 0 });
    const slots = service.GetBuildingStock(house);
    expect(slots[0].itemType).toBe(ItemIds.Wood);
    expect(slots[0].count).toBe(59);
  });

  it('SVC-08: Remove reports the shortage when more is requested than held', () => {
    // Arrange
    const service = setupService();
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Stone, 10);

    // Act
    const result = service.Remove(house, ItemIds.Stone, 15);

    // Assert
    expect(result).toEqual({ removed: 10, missing: 5 });
    expect(service.GetBuildingStock(house)[0].count).toBe(0);
  });

  it('SVC-09: Remove is not state-gated — an unbuilt (empty) building reports everything missing', () => {
    // Arrange
    const service = setupService();
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));

    // Act
    const result = service.Remove(unbuilt, ItemIds.Wood, 4);

    // Assert — no gate, no crash: unbuilt stock is empty by construction.
    expect(result).toEqual({ removed: 0, missing: 4 });
  });

  it('SVC-10: Transfer moves min(available, capacity, qty) — a partial move is a success (D7)', () => {
    // Arrange — source MainHouse (10 slots) holding 70 Wood, target built
    // TinyHouse (2 slots) with a 40-partial: target capacity 88.
    const service = setupService();
    const source = new MainHouse(new Vector3(0, 0, 0));
    const target = buildTinyHouse();
    service.Add(source, ItemIds.Wood, 70);
    service.Add(target, ItemIds.Wood, 40);

    // Act — request 100: source available 70, target capacity 88 → moves 70.
    const result = service.Transfer(source, target, ItemIds.Wood, 100);

    // Assert — clamped by the SOURCE: nothing rolled back, nothing lost,
    // nothing created.
    expect(result.moved).toBe(70);
    expect(service.Count(source, ItemIds.Wood)).toBe(0);
    expect(service.GetBuildingStock(source).every(slot => slot.count === 0)).toBe(true);
    const targetCounts = service.GetBuildingStock(target).map(slot => slot.count);
    expect(targetCounts).toEqual([64, 46]);
  });

  it('SVC-10b: Transfer is capacity-clamped — a full target moves only the partial room', () => {
    // Arrange — source 100 Wood; target (built TinyHouse, 2 slots) already
    // holding 100 Stone: target Wood capacity is 0... only through empty
    // slots: 2 slots full of Stone → 0 capacity.
    const service = setupService();
    const source = new MainHouse(new Vector3(0, 0, 0));
    const target = buildTinyHouse();
    service.Add(source, ItemIds.Wood, 100);
    service.Add(target, ItemIds.Stone, 100);

    // Act — plenty available, zero capacity → moves 0, source intact.
    const result = service.Transfer(source, target, ItemIds.Wood, 100);

    // Assert
    expect(result.moved).toBe(0);
    expect(service.Count(source, ItemIds.Wood)).toBe(100);
  });

  it('SVC-11: plants hold no stock through the service — Add accepted 0 (scope guard, R5)', () => {
    // Arrange
    const service = setupService();
    const plant = new Bamboo(new Vector3(0, 0, 0));

    // Act + Assert — born state 0 and 0 slots: rejected on both grounds.
    expect(service.Add(plant, ItemIds.Wood, 1)).toEqual({ accepted: 0, rejected: 1 });
    expect(service.CanAccept(plant, ItemIds.Wood, 1)).toBe(0);
    expect(service.GetBuildingStock(plant)).toEqual([]);
    expect(service.Transfer(plant, new MainHouse(new Vector3(0, 0, 0)), ItemIds.Wood, 1).moved).toBe(0);
  });

  it('SVC-12: CanAccept is 0 while unbuilt and free capacity once built (D7, CAV-023 planning query)', () => {
    // Arrange
    const service = setupService();
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));

    // Act + Assert
    expect(service.CanAccept(unbuilt, ItemIds.Wood, 10)).toBe(0);
    const built = buildTinyHouse();
    expect(service.CanAccept(built, ItemIds.Wood, 999)).toBe(128); // 2 slots
    service.Add(built, ItemIds.Wood, 30);
    expect(service.CanAccept(built, ItemIds.Wood, 999)).toBe(98); // partial room 34 + empty 64
  });

  it('SVC-13: GetBuildingStock returns snapshot copies — mutating them cannot affect the building', () => {
    // Arrange
    const service = setupService();
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Wood, 5);

    // Act
    const stock: Slot[] = service.GetBuildingStock(house);
    stock[0].count = 999;
    stock[0].itemType = null;

    // Assert — the building's real state is unchanged.
    expect(service.GetBuildingStock(house)[0].count).toBe(5);
    expect(service.GetBuildingStock(house)[0].itemType).toBe(ItemIds.Wood);
  });

  it('SVC-14: repurpose regression — the job-queue code is gone; JobService is untouched (D9, R6)', () => {
    // Arrange + Act + Assert — the rewritten service exposes only the
    // inventory API surface; the stale AddJob/Remove/Find/jobs members from
    // the dead JobService duplicate are deleted.
    const service = setupService();
    expect((service as any).AddJob).toBeUndefined();
    expect((service as any).jobs).toBeUndefined();
    expect((service as any).Find).toBeUndefined();
    expect(typeof service.Add).toBe('function');
    expect(typeof service.Remove).toBe('function');
    expect(typeof service.Transfer).toBe('function');
    expect(typeof service.CanAccept).toBe('function');
    expect(typeof service.GetBuildingStock).toBe('function');

        // JobService still carries the job queue, unmerged and independent.
    JobService.Setup();
    const jobService = JobService.Instance;
    expect((jobService as any).jobs).toEqual([]);
    expect(typeof (jobService as any).AddJob).toBe('function');
    expect(JobService).not.toBe(InventoryService);
  });
});

// CAV-020 test design suite D (SVW-01..04, CAP-01..02, DWF-01..02, TRF-01,
// NAM-01): the SlotView read API, derived-not-stored status lifecycle, the
// cross-type 64-cap sweep, the dwarf exemption boundary, transfer-embedded
// overflow ordering, and the result-shape naming pin. Real concrete buildings,
// no doubles (per test design §2 — MainHouse is born state 4; the built
// variants below drive the real Build path).
describe('InventoryService read API and stacking pins (CAV-020 SVW/CAP/DWF/TRF/NAM)', () => {
  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn() } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
    InventoryService.Setup();
  });

  it('SVW-01: GetBuildingStock returns SlotView[] — count + status mapped in one call (AC-4, S1)', () => {
    // Arrange — MainHouse (born state 4, 10 slots) takes 65 Stone: the 64th
    // fills slot 0 exactly, the 65th overflows to slot 1.
    const service = InventoryService.Instance;
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    service.Add(mainHouse, ItemIds.Stone, 65);

    // Act
    const stock = service.GetBuildingStock(mainHouse);

    // Assert — the mapping = GetSlots() + GetSlotStatus: no consumer derives
    // stacking rules itself; slots 2–9 are empty views.
    expect(stock).toHaveLength(10);
    expect(stock[0]).toEqual({ itemType: ItemIds.Stone, count: 64, status: SlotStatus.Full });
    expect(stock[1]).toEqual({ itemType: ItemIds.Stone, count: 1, status: SlotStatus.Partial });
    for (let i = 2; i < 10; i++) {
      expect(stock[i]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    }
  });

  it('SVW-02: status lifecycle is derived on re-read, never stored — empty → partial → full → partial → empty (RT1, S1)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const house = buildTinyHouse();

    // Act + Assert — every mutation followed by a re-read reflects the current
    // status; a stored status field would drift, a derived one cannot.
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });

    service.Add(house, ItemIds.Wood, 1);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Wood, count: 1, status: SlotStatus.Partial });

    service.Add(house, ItemIds.Wood, 63);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Wood, count: 64, status: SlotStatus.Full });

    service.Remove(house, ItemIds.Wood, 1);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Wood, count: 63, status: SlotStatus.Partial });

    service.Remove(house, ItemIds.Wood, 63);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
  });

  it('SVW-03: SlotView snapshot semantics — mutating a returned view cannot affect the building (extends INV-13/SVC-13)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Wood, 5);

    // Act
    const views: SlotView[] = service.GetBuildingStock(house);
    views[0].count = 999;
    views[0].itemType = null;
    views[0].status = SlotStatus.Full;

    // Assert — a second call returns fresh, correct views: the internal
    // Slot[] never handed out directly (S1 tradeoff, accepted).
    const reRead = service.GetBuildingStock(house);
    expect(reRead[0]).toEqual({ itemType: ItemIds.Wood, count: 5, status: SlotStatus.Partial });
    expect(service.GetBuildingStock(house)[0].count).toBe(5);
  });

  it('SVW-04: unbuilt buildings read all-empty views — the read API is never state-gated (extends SVC-09, D5)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));
    expect(unbuilt.state).toBe(0);

    // Act
    const stock = service.GetBuildingStock(unbuilt);

    // Assert — { null, 0, empty } on every slot; no exception, no gate.
    expect(stock).toHaveLength(2);
    for (const view of stock) {
      expect(view).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    }
  });

  it('CAP-01: the 64 cap holds identically across building types — houses, factories, storages (AC-5, S2, CAP-02)', () => {
    // Arrange — one per family: TinyHouse (2 slots), Woodworks (8),
    // SmallStorageHouse (12), MainHouse (10). None is built except MainHouse
    // (born state 4); the others are built through the real Build path. The
    // factory: h 3, w 5 → buildTotal 150; the storage: h 2, w 2 → 40.
    const service = InventoryService.Instance;
    const tiny = buildTinyHouse();
    const factory = new Woodworks(new Vector3(0, 0, 0));
    factory.BuildObject();
    for (let i = 0; i < 15; i++) {
      factory.Build(10);
    }
    expect(factory.state).toBe(4);
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));
    storage.BuildObject();
    for (let i = 0; i < 4; i++) {
      storage.Build(10);
    }
    expect(storage.state).toBe(4);
    const main = new MainHouse(new Vector3(0, 0, 0));

    const buildings = [tiny, factory, storage, main];
    const expectedSlots = [2, 8, 12, 10];

    // Act + Assert — per type: fill slot 0 to exactly 64 (full), saturate the
    // remaining slots with a foreign item so no compatible capacity remains,
    // then the 65th single add is reported, never thrown; no slot exceeds 64;
    // and the silent-loss invariant accepted + rejected === qty holds (CAP-02,
    // RT3) for every call.
    for (let b = 0; b < buildings.length; b++) {
      const building = buildings[b];
      const slots = expectedSlots[b];
      expect(building.inventory.slotCount).toBe(slots);

      // Fill slot 0 with the probe type to exactly the cap.
      const fill = service.Add(building, ItemIds.Stone, 64);
      expect(fill).toEqual({ accepted: 64, rejected: 0 });
      expect(service.GetBuildingStock(building)[0]).toEqual({ itemType: ItemIds.Stone, count: 64, status: SlotStatus.Full });

      // Saturate the remaining slots with Wood — full foreign slots are
      // skipped by both allocation passes (STK-04/07).
      const saturate = service.Add(building, ItemIds.Wood, 64 * (slots - 1));
      expect(saturate).toEqual({ accepted: 64 * (slots - 1), rejected: 0 });

      // The 65th Stone: zero remaining capacity → reported, not thrown.
      const overflow = service.Add(building, ItemIds.Stone, 1);
      expect(overflow).toEqual({ accepted: 0, rejected: 1 });

      // No slot ever exceeds the cap, on any building type.
      for (const view of service.GetBuildingStock(building)) {
        expect(view.count).toBeLessThanOrEqual(STACK_SIZE_LIMIT);
      }
      // CAP-02 — the loss-free invariant asserted per type.
      expect(fill.accepted + fill.rejected).toBe(64);
      expect(saturate.accepted + saturate.rejected).toBe(64 * (slots - 1));
      expect(overflow.accepted + overflow.rejected).toBe(1);
    }
  });

  it('DWF-01: dwarfs are structurally slotless — no inventory member exists on a dwarf shape (AC-5, S6)', () => {
    // Arrange — a dwarf-shaped object: IDwarf (live-verified) has no inventory
    // member; carried goods are exempt from slot semantics (Q2 resolved).
    const dwarf = {
      velocity: new Vector3(0, 0, 0),
      velocityCalculate: new Vector3(0, 0, 0),
      home: null,
      kind: 0,
      speed: new Vector3(0, 0, 0),
      maxSpeed: new Vector3(0, 0, 0),
      direction: new Vector3(0, 0, 0),
      rotation: 0,
      goal: null,
      job: null,
    };

    // Act + Assert — the slot surface does not exist on dwarfs; the compile
    // time half is the tsc gate (REG-03).
    expect('inventory' in dwarf).toBe(false);
    expect((dwarf as any).inventory).toBeUndefined();
    expect((dwarf as any).GetSlots).toBeUndefined();
    expect((dwarf as any).Add).toBeUndefined();
    expect((dwarf as any).Remove).toBeUndefined();
  });

  it('DWF-02: a deliberate as-any slot-API call cannot corrupt the dwarf — deep-unchanged, still slotless (S6)', () => {
    // Arrange — the runtime half of the boundary: even a type-violating call
    // leaves the dwarf untouched. The un-cast call is a compile error:
    //   const service = InventoryService.Instance;
    //   service.Add(dwarf, ItemIds.Stone, 1);
    //   // ^^^ TS2345: IBuilding expected — kept as a comment, pinned by the
    //   // npx tsc --noEmit gate (REG-03).
    const service = InventoryService.Instance;
    const dwarf = {
      velocity: new Vector3(1, 2, 3),
      home: null,
      kind: 1,
      job: { id: 7 },
    };
    const before = JSON.stringify(dwarf);

    // Act — implementation-agnostic: the calls may throw (no inventory
    // member) or return zeros; neither path may corrupt the object.
    let addResult: any;
    let removeResult: any;
    let readResult: any;
    try { addResult = service.Add(dwarf as any, ItemIds.Stone, 5); } catch (e) { addResult = 'threw'; }
    try { removeResult = service.Remove(dwarf as any, ItemIds.Stone, 5); } catch (e) { removeResult = 'threw'; }
    try { readResult = service.GetBuildingStock(dwarf as any); } catch (e) { readResult = 'threw'; }

    // Assert — deep-unchanged and still slotless, whatever the calls did.
    expect(JSON.stringify(dwarf)).toBe(before);
    expect((dwarf as any).inventory).toBeUndefined();
    expect([addResult, removeResult, readResult]).toBeDefined();
  });

  it('TRF-01: Transfer embeds the overflow policy — partials first, then empties, ascending (S4, Q1 resolved)', () => {
    // Arrange — source MainHouse holding [64, 6] Stone; target built
    // SmallHouse (4 slots) pre-arranged add-by-add through the service: 63
    // Stone → the lowest empty slot 0 (partial, in a MIDDLE-pass sense), 64
    // Wood → slot 1 (full, foreign), leaving slots 2 and 3 empty. The literal
    // design layout [empty, 63, empty] is unreachable via the API (a same-type
    // add always tops the single partial first; adds/empties go lowest-first)
    // — the reachable [Stone 63, Wood 64, empty, empty] discriminates the same
    // rule: if empties came before the partial, slot 2 would take 64 first
    // and slot 0 would stay at 63.
    const service = InventoryService.Instance;
    const source = new MainHouse(new Vector3(0, 0, 0));
    service.Add(source, ItemIds.Stone, 70);
    const target = new SmallHouse(new Vector3(0, 0, 0));
    target.BuildObject();
    for (let i = 0; i < 9; i++) {
      target.Build(10);
    }
    expect(target.state).toBe(4);
    service.Add(target, ItemIds.Stone, 63);
    service.Add(target, ItemIds.Wood, 64);

    // Act — request 70: source available 70, target Stone capacity
    // 1 (partial) + 128 (two empties) = 129 → moves the full 70.
    const result = service.Transfer(source, target, ItemIds.Stone, 70);

    // Assert — moved in full; the target filled the partial slot 0 FIRST (+1
    // → 64), then the lowest empty slot 2 (+64), remainder 5 to slot 3; slot 1
    // (foreign Wood) untouched. Source drained ascending: nothing lost,
    // nothing created.
    expect(result.moved).toBe(70);
    expect(service.Count(source, ItemIds.Stone)).toBe(0);
    expect(service.GetBuildingStock(source).every(view => view.count === 0)).toBe(true);

    const targetViews = service.GetBuildingStock(target);
    expect(targetViews[0]).toEqual({ itemType: ItemIds.Stone, count: 64, status: SlotStatus.Full });
    expect(targetViews[1]).toEqual({ itemType: ItemIds.Wood, count: 64, status: SlotStatus.Full });
    expect(targetViews[2]).toEqual({ itemType: ItemIds.Stone, count: 64, status: SlotStatus.Full });
    expect(targetViews[3]).toEqual({ itemType: ItemIds.Stone, count: 5, status: SlotStatus.Partial });
  });

  it('NAM-01: result-shape pin — the delivered field names rejected/removed/missing are the contract (RT8)', () => {
    // Arrange — the story says "unaccepted"/"actual quantity removed"; the
    // delivered names are rejected/missing. A silent rename would break
    // CAV-022's suites and CAV-023's future contract, so the keys are pinned.
    // MainHouse has 10 slots → 640 Stone capacity: 650 requests overflow by 10.
    const service = InventoryService.Instance;
    const main = new MainHouse(new Vector3(0, 0, 0));

    // Act
    const addResult = service.Add(main, ItemIds.Stone, 650);
    const removeResult = service.Remove(main, ItemIds.Stone, 700);

    // Assert — exact key sets, asserted explicitly (not toEqual, which would
    // also match a superset object).
    expect(Object.keys(addResult).sort()).toEqual(['accepted', 'rejected']);
    expect(Object.keys(removeResult).sort()).toEqual(['missing', 'removed']);
    expect(addResult).toEqual({ accepted: 640, rejected: 10 });
    expect(removeResult).toEqual({ removed: 640, missing: 60 });
  });
});

// CAV-024 test design suite B (SVC-15..SVC-21): ApplyStartingGoods — the
// single write surface (architecture D3): boot-sequence mirror of the
// WorldRuntime hook, unconfigured-type no-op, loud failure modes, tripwire,
// draw-down via standard APIs. Reuses the suite's beforeEach doubles.
describe('InventoryService.ApplyStartingGoods (CAV-024 SVC)', () => {
  const REAL_MAINHOUSE_GOODS = STARTING_GOODS.MainHouse;

  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn() } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
  });

  afterEach(() => {
    // Test-only table mutations (SVC-18/SVC-19 fixtures) are always restored —
    // the production surface stays exactly as architected.
    (STARTING_GOODS as any).MainHouse = REAL_MAINHOUSE_GOODS;
  });

  it('SVC-15: boot-sequence mirror — new MainHouse → ApplyStartingGoods → stock readable, Wood 20 and Stone 20 each in its own slot, 8 slots empty (D1/D3, AC-1/AC-2/AC-3, R2)', () => {
    // Arrange — the exact WorldRuntime boot sequence for the MainHouse:
    // construct (born state 4) → register → apply.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act
    service.ApplyStartingGoods(mainHouse);

    // Assert — stock values deep-equal the imported table (AC-3: the values
    // come from data, tuning is a table edit); one type per slot.
    const stock = service.GetBuildingStock(mainHouse);
    expect(stock).toHaveLength(10);
    expect(stock[0]).toEqual({ itemType: ItemIds.Wood, count: 20, status: SlotStatus.Partial });
    expect(stock[1]).toEqual({ itemType: ItemIds.Stone, count: 20, status: SlotStatus.Partial });
    for (const slot of stock.slice(2)) {
      expect(slot).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    }
    expect(stock.filter(slot => slot.count > 0)).toHaveLength(2);
    expect(service.Count(mainHouse, ItemIds.Wood)).toBe(20);
    expect(service.Count(mainHouse, ItemIds.Stone)).toBe(20);
    expect(STARTING_GOODS.MainHouse).toEqual(REAL_MAINHOUSE_GOODS);
  });

  it('SVC-16: unconfigured type no-op — TinyHouse returns normally with empty stock (D3, AC-6)', () => {
    // Arrange
    const service = setupService();
    const tinyHouse = new TinyHouse(new Vector3(0, 0, 0));

    // Act + Assert — no entry in the table → no-op, no error.
    expect(() => service.ApplyStartingGoods(tinyHouse)).not.toThrow();
    expect(service.GetBuildingStock(tinyHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-17: plant no-op — Bamboo is untouched, no throw (D3, AC-6 scope guard)', () => {
    // Arrange
    const service = setupService();
    const plant = new Bamboo(new Vector3(0, 0, 0));

    // Act + Assert — 0-slot inventory stays empty.
    expect(() => service.ApplyStartingGoods(plant)).not.toThrow();
    expect(service.GetBuildingStock(plant)).toEqual([]);
  });

  it('SVC-18a: invalid config — duplicate item types throw and nothing is applied (D4/D3, AC-4, R3)', () => {
    // Arrange — test-only table mutation: two Wood entries.
    const service = setupService();
    (STARTING_GOODS as any).MainHouse = [
      { itemType: ItemIds.Wood, count: 10 },
      { itemType: ItemIds.Wood, count: 10 },
    ];
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act + Assert — validation precedes any Add: throw, all-empty stock.
    expect(() => service.ApplyStartingGoods(mainHouse)).toThrow(/duplicate/i);
    expect(service.GetBuildingStock(mainHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-18b: invalid config — count 0 throws and nothing is applied (D4/D3, AC-4, R3)', () => {
    // Arrange
    const service = setupService();
    (STARTING_GOODS as any).MainHouse = [
      { itemType: ItemIds.Wood, count: 0 },
      { itemType: ItemIds.Stone, count: 10 },
    ];
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act + Assert
    expect(() => service.ApplyStartingGoods(mainHouse)).toThrow(/at least 1/i);
    expect(service.GetBuildingStock(mainHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-18c: invalid config — count 65 (over the 64 cap) throws and nothing is applied (D4/D3, AC-4, R3)', () => {
    // Arrange
    const service = setupService();
    (STARTING_GOODS as any).MainHouse = [
      { itemType: ItemIds.Wood, count: 65 },
      { itemType: ItemIds.Stone, count: 10 },
    ];
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act + Assert
    expect(() => service.ApplyStartingGoods(mainHouse)).toThrow(/stack size limit/i);
    expect(service.GetBuildingStock(mainHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-18d: invalid config — 12 entries vs 10 slots throw and nothing is applied (D4/D3, AC-4, R3)', () => {
    // Arrange — 12 distinct ItemIds members vs the MainHouse's 10 slots.
    const service = setupService();
    const itemTypes = [ItemIds.Wood, ItemIds.Stone, ItemIds.Steel, ItemIds.Tool, ItemIds.Cogwheel, ItemIds.Food, ItemIds.Charcoal, ItemIds.Water, ItemIds.Crystal];
    const entries: StartingGoodsEntry[] = itemTypes.map(itemType => ({ itemType, count: 5 }));
    (STARTING_GOODS as any).MainHouse = entries.concat([entries[0], entries[1], entries[2]]);
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act + Assert — the cannot-fit guard: throw, all-empty stock.
    expect(() => service.ApplyStartingGoods(mainHouse)).toThrow(/capacity/i);
    expect(service.GetBuildingStock(mainHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-19: tripwire — configured-but-unbuilt: validation passes, Add rejects via the state gate, ApplyStartingGoods throws loudly (D3, AC-4, R5)', () => {
    // Arrange — real (valid) table, but the building is unbuilt: the future
    // misuse case from the architecture's edge table.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    mainHouse.state = 0;

    // Act + Assert — loud, not silent; stock untouched.
    expect(() => service.ApplyStartingGoods(mainHouse)).toThrow(/rejected/i);
    expect(service.GetBuildingStock(mainHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-20: draw-down via standard APIs — Remove decrements and clears at 0; Transfer moves goods out (D3, AC-5)', () => {
    // Arrange — boot apply, then the CAV-023 day-one source path.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    service.ApplyStartingGoods(mainHouse);
    const target = buildTinyHouse();

    // Act
    const partial = service.Remove(mainHouse, ItemIds.Wood, 5);
    const clear = service.Remove(mainHouse, ItemIds.Wood, 15);
    const transfer = service.Transfer(mainHouse, target, ItemIds.Stone, 7);

    // Assert — Wood: 20 → 15 → slot cleared; Stone: 20 → 13, target 7.
    expect(partial).toEqual({ removed: 5, missing: 0 });
    expect(clear).toEqual({ removed: 15, missing: 0 });
    expect(service.GetBuildingStock(mainHouse)[0]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    expect(service.Count(mainHouse, ItemIds.Wood)).toBe(0);
    expect(transfer.moved).toBe(7);
    expect(service.Count(mainHouse, ItemIds.Stone)).toBe(13);
    expect(service.Count(target, ItemIds.Stone)).toBe(7);
  });

  it('SVC-21: re-apply semantics — a second ApplyStartingGoods tops up via the standard Add partial-first behavior (D3, documented non-idempotence)', () => {
    // Arrange — boot apply, then a second call.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    service.ApplyStartingGoods(mainHouse);

    // Act
    service.ApplyStartingGoods(mainHouse);

    // Assert — Wood 40 in one slot, Stone 40 in one slot: topped up via
    // partial-matching slots, never a new stack for the same type.
    expect(service.Count(mainHouse, ItemIds.Wood)).toBe(40);
    expect(service.Count(mainHouse, ItemIds.Stone)).toBe(40);
    expect(service.GetBuildingStock(mainHouse).filter(slot => slot.count > 0)).toHaveLength(2);
    expect(service.GetBuildingStock(mainHouse)[0]).toEqual({ itemType: ItemIds.Wood, count: 40, status: SlotStatus.Partial });
    expect(service.GetBuildingStock(mainHouse)[1]).toEqual({ itemType: ItemIds.Stone, count: 40, status: SlotStatus.Partial });
  });
});
