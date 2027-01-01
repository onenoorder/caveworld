import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses require cycle from the services side first is the established
// convention (Plant.test / EntityService.test).
import { InventoryService, JobService, TextureService, EntityService, MapService } from '_services/index';
import { Bamboo, BambooField, Tree, Slot, SlotStatus, SlotView, STACK_SIZE_LIMIT, Steelworks, SmallStorageHouse, STARTING_GOODS, StartingGoodsEntry, Inventory } from '_buildings/index';
import { MainHouse, TinyHouse, SmallHouse } from '_houses/index';
import { ItemIds } from '_utilities/Enums';
import { RedDwarf, DWARF_CARRY_LIMIT, GiveCarried, TakeCarried } from '_dwarfs/index';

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
    // CAV-019 (test design §2): extended for dwarf construction — Dwarf's
    // material path calls GetDwarfTexture during BuildObject/Tick.
    GetDwarfTexture: jest.fn(() => fakeTexture),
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
    const result = service.Add(unbuilt, ItemIds.Planks, 10);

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
    const result = service.Add(house, ItemIds.Planks, 10);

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
    const over = service.Add(house, ItemIds.Planks, 129);
    const more = service.Add(house, ItemIds.Planks, 10);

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
    service.Add(house, ItemIds.Planks, 64);

    // Act
    const result = service.Remove(house, ItemIds.Planks, 5);

    // Assert — 59 remain in the slot; the stack was decremented, not removed.
    expect(result).toEqual({ removed: 5, missing: 0 });
    const slots = service.GetBuildingStock(house);
    expect(slots[0].itemType).toBe(ItemIds.Planks);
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
    const result = service.Remove(unbuilt, ItemIds.Planks, 4);

    // Assert — no gate, no crash: unbuilt stock is empty by construction.
    expect(result).toEqual({ removed: 0, missing: 4 });
  });

  it('SVC-10: Transfer moves min(available, capacity, qty) — a partial move is a success (D7)', () => {
    // Arrange — source MainHouse (10 slots) holding 70 Wood, target built
    // TinyHouse (2 slots) with a 40-partial: target capacity 88.
    const service = setupService();
    const source = new MainHouse(new Vector3(0, 0, 0));
    const target = buildTinyHouse();
    service.Add(source, ItemIds.Planks, 70);
    service.Add(target, ItemIds.Planks, 40);

    // Act — request 100: source available 70, target capacity 88 → moves 70.
    const result = service.Transfer(source, target, ItemIds.Planks, 100);

    // Assert — clamped by the SOURCE: nothing rolled back, nothing lost,
    // nothing created.
    expect(result.moved).toBe(70);
    expect(service.Count(source, ItemIds.Planks)).toBe(0);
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
    service.Add(source, ItemIds.Planks, 100);
    service.Add(target, ItemIds.Stone, 100);

    // Act — plenty available, zero capacity → moves 0, source intact.
    const result = service.Transfer(source, target, ItemIds.Planks, 100);

    // Assert
    expect(result.moved).toBe(0);
    expect(service.Count(source, ItemIds.Planks)).toBe(100);
  });

  it('SVC-11: plants hold no stock through the service — Add accepted 0 (scope guard, R5)', () => {
    // Arrange
    const service = setupService();
    const plant = new BambooField(new Vector3(0, 0, 0));

    // Act + Assert — born state 0 and 0 slots: rejected on both grounds.
    expect(service.Add(plant, ItemIds.Planks, 1)).toEqual({ accepted: 0, rejected: 1 });
    expect(service.CanAccept(plant, ItemIds.Planks, 1)).toBe(0);
    expect(service.GetBuildingStock(plant)).toEqual([]);
    expect(service.Transfer(plant, new MainHouse(new Vector3(0, 0, 0)), ItemIds.Planks, 1).moved).toBe(0);
  });

  it('SVC-12: CanAccept is 0 while unbuilt and free capacity once built (D7, CAV-023 planning query)', () => {
    // Arrange
    const service = setupService();
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));

    // Act + Assert
    expect(service.CanAccept(unbuilt, ItemIds.Planks, 10)).toBe(0);
    const built = buildTinyHouse();
    expect(service.CanAccept(built, ItemIds.Planks, 999)).toBe(128); // 2 slots
    service.Add(built, ItemIds.Planks, 30);
    expect(service.CanAccept(built, ItemIds.Planks, 999)).toBe(98); // partial room 34 + empty 64
  });

  it('SVC-13: GetBuildingStock returns snapshot copies — mutating them cannot affect the building', () => {
    // Arrange
    const service = setupService();
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Planks, 5);

    // Act
    const stock: Slot[] = service.GetBuildingStock(house);
    stock[0].count = 999;
    stock[0].itemType = null;

    // Assert — the building's real state is unchanged.
    expect(service.GetBuildingStock(house)[0].count).toBe(5);
    expect(service.GetBuildingStock(house)[0].itemType).toBe(ItemIds.Planks);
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

    service.Add(house, ItemIds.Planks, 1);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Planks, count: 1, status: SlotStatus.Partial });

    service.Add(house, ItemIds.Planks, 63);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Planks, count: 64, status: SlotStatus.Full });

    service.Remove(house, ItemIds.Planks, 1);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Planks, count: 63, status: SlotStatus.Partial });

    service.Remove(house, ItemIds.Planks, 63);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
  });

  it('SVW-03: SlotView snapshot semantics — mutating a returned view cannot affect the building (extends INV-13/SVC-13)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Planks, 5);

    // Act
    const views: SlotView[] = service.GetBuildingStock(house);
    views[0].count = 999;
    views[0].itemType = null;
    views[0].status = SlotStatus.Full;

    // Assert — a second call returns fresh, correct views: the internal
    // Slot[] never handed out directly (S1 tradeoff, accepted).
    const reRead = service.GetBuildingStock(house);
    expect(reRead[0]).toEqual({ itemType: ItemIds.Planks, count: 5, status: SlotStatus.Partial });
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
    // Arrange — one per family: TinyHouse (2 slots), Steelworks (8, the ungated
    // factory stand-in (the Stoneworks is recipe-gated as of CAV-028),
    // SmallStorageHouse (12), MainHouse (10). None is built except MainHouse
    // (born state 4); the others are built through the real Build path. The
    // factory: h 3, w 5 → buildTotal 150; the storage: h 2, w 2 → 40.
    const service = InventoryService.Instance;
    const tiny = buildTinyHouse();
    const factory = new Steelworks(new Vector3(0, 0, 0));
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
      const saturate = service.Add(building, ItemIds.Planks, 64 * (slots - 1));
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
    service.Add(target, ItemIds.Planks, 64);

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
    expect(targetViews[1]).toEqual({ itemType: ItemIds.Planks, count: 64, status: SlotStatus.Full });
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

  it('SVC-15: boot-sequence mirror — starting goods fill six stacks and leave five slots empty (CAV-027)', () => {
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
    expect(stock[0]).toEqual({ itemType: ItemIds.Bamboo, count: 64, status: SlotStatus.Full });
    expect(stock[1]).toEqual({ itemType: ItemIds.Bamboo, count: 64, status: SlotStatus.Full });
    expect(stock[2]).toEqual({ itemType: ItemIds.Stone, count: 32, status: SlotStatus.Partial });
    expect(stock[3]).toEqual({ itemType: ItemIds.Log, count: 64, status: SlotStatus.Full });
        expect(stock[4]).toEqual({ itemType: ItemIds.Planks, count: 40, status: SlotStatus.Partial });
    expect(stock[5]).toEqual({ itemType: ItemIds.Brick, count: 32, status: SlotStatus.Partial });
    for (const slot of stock.slice(6)) {
      expect(slot).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    }
    expect(stock.filter(slot => slot.count > 0)).toHaveLength(6);
    expect(service.Count(mainHouse, ItemIds.Bamboo)).toBe(128);
    expect(service.Count(mainHouse, ItemIds.Stone)).toBe(32);
    expect(service.Count(mainHouse, ItemIds.Log)).toBe(64);
    expect(service.Count(mainHouse, ItemIds.Planks)).toBe(40);
    expect(service.Count(mainHouse, ItemIds.Brick)).toBe(32);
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
    const plant = new BambooField(new Vector3(0, 0, 0));

    // Act + Assert — 0-slot inventory stays empty.
    expect(() => service.ApplyStartingGoods(plant)).not.toThrow();
    expect(service.GetBuildingStock(plant)).toEqual([]);
  });

  it('SVC-18a: invalid config — duplicate item types throw and nothing is applied (D4/D3, AC-4, R3)', () => {
    // Arrange — test-only table mutation: two Wood entries.
    const service = setupService();
    (STARTING_GOODS as any).MainHouse = [
      { itemType: ItemIds.Planks, count: 10 },
      { itemType: ItemIds.Planks, count: 10 },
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
      { itemType: ItemIds.Planks, count: 0 },
      { itemType: ItemIds.Stone, count: 10 },
    ];
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act + Assert
    expect(() => service.ApplyStartingGoods(mainHouse)).toThrow(/at least 1/i);
    expect(service.GetBuildingStock(mainHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-18c: invalid config — goods requiring more stacks than the inventory capacity throw without applying (D4/D3, AC-4, R3)', () => {
    // Arrange
    const service = setupService();
    (STARTING_GOODS as any).MainHouse = [
      { itemType: ItemIds.Planks, count: 641 },
      { itemType: ItemIds.Stone, count: 10 },
    ];
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));

    // Act + Assert
    expect(() => service.ApplyStartingGoods(mainHouse)).toThrow(/capacity/i);
    expect(service.GetBuildingStock(mainHouse).every(slot => slot.count === 0)).toBe(true);
  });

  it('SVC-18d: invalid config — 12 entries vs 10 slots throw and nothing is applied (D4/D3, AC-4, R3)', () => {
    // Arrange — 12 distinct ItemIds members vs the MainHouse's 10 slots.
    const service = setupService();
    const itemTypes = [ItemIds.Planks, ItemIds.Stone, ItemIds.Steel, ItemIds.Tool, ItemIds.Cogwheel, ItemIds.Food, ItemIds.Charcoal, ItemIds.Water, ItemIds.Crystal];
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
    const partial = service.Remove(mainHouse, ItemIds.Bamboo, 5);
    const clear = service.Remove(mainHouse, ItemIds.Bamboo, 123);
    const transfer = service.Transfer(mainHouse, target, ItemIds.Stone, 7);

    // Assert — Bamboo: 128 → 123 → 0; Stone: 32 → 25, target 7.
    expect(partial).toEqual({ removed: 5, missing: 0 });
    expect(clear).toEqual({ removed: 123, missing: 0 });
    expect(service.GetBuildingStock(mainHouse)[0]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    expect(service.Count(mainHouse, ItemIds.Bamboo)).toBe(0);
    expect(transfer.moved).toBe(7);
    expect(service.Count(mainHouse, ItemIds.Stone)).toBe(25);
    expect(service.Count(target, ItemIds.Stone)).toBe(7);
  });

  it('SVC-21: re-apply semantics — a second ApplyStartingGoods tops up via the standard Add partial-first behavior (D3, documented non-idempotence)', () => {
    // Arrange — boot apply, then a second call.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    service.ApplyStartingGoods(mainHouse);

    // Act
    service.ApplyStartingGoods(mainHouse);

    // Assert — the second application tops up partial stacks first, then uses
    // additional slots for overflow.
    const stock = service.GetBuildingStock(mainHouse);
    expect(service.Count(mainHouse, ItemIds.Bamboo)).toBe(256);
    expect(service.Count(mainHouse, ItemIds.Stone)).toBe(64);
    expect(service.Count(mainHouse, ItemIds.Log)).toBe(128);
        expect(service.Count(mainHouse, ItemIds.Planks)).toBe(80);
    expect(service.Count(mainHouse, ItemIds.Brick)).toBe(64);
    expect(stock.filter(slot => slot.count > 0)).toHaveLength(10);
  });
});

// CAV-019 test design suite B (DWF-10..DWF-24): the dwarf-carrying service ops
// (architecture D2/D5/D6) — Give/Take delegation to the pure rules, Deposit
// clamp-to-carried-first + Add through the existing built-state gate (no
// duplication, no loss), Withdraw kind-rule + capacity-clamp composition.
// Dwarfs are constructed for real (JobService.Setup() first, per the
// EntityService.test precedent); buildings go through the real Build path
// (buildTinyHouse) so the seam's gate is exercised exactly as production runs
// it — never re-implemented in the test.
describe('InventoryService dwarf ops (CAV-019 DWF)', () => {
  // jsdom provides no 2D canvas context (test design fact 6); the badge glyph
  // pipeline needs one at dwarf construction. Stub at the DOM boundary.
  const anyHTMLCanvasElement: any = (global as any).HTMLCanvasElement;
  const originalGetContext: any = anyHTMLCanvasElement
    ? anyHTMLCanvasElement.prototype.getContext
    : undefined;
  const fake2dContext: any = new Proxy({}, {
    get: (_target: unknown, prop: string | symbol) => {
      if (prop === 'canvas') {
        return { width: 48, height: 48 };
      }
      return () => undefined;
    },
    set: () => true,
  });

  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn() } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
    JobService.Setup();
    InventoryService.Setup();
    if (anyHTMLCanvasElement) {
      anyHTMLCanvasElement.prototype.getContext = jest.fn(() => fake2dContext);
    }
  });

  afterEach(() => {
    if (anyHTMLCanvasElement && originalGetContext) {
      anyHTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  // A freshly spawned dwarf: real entity, carried state { null, 0 }.
  function spawnDwarf(): RedDwarf {
    return new RedDwarf(new Vector3(1, 1, 0), null);
  }

  it('DWF-10: Give boundary matrix on a real spawned dwarf — qty 0/1/6/7, dwarf stays slotless (AC-1/AC-4, R2)', () => {
    // Arrange
    const service = InventoryService.Instance;

    const cases: Array<{ qty: number; accepted: number; rejected: number; count: number; kind: ItemIds | null }> = [
      { qty: 0, accepted: 0, rejected: 0, count: 0, kind: null },
      { qty: 1, accepted: 1, rejected: 0, count: 1, kind: ItemIds.Planks },
      { qty: 6, accepted: 6, rejected: 0, count: 6, kind: ItemIds.Planks },
      { qty: 7, accepted: 6, rejected: 1, count: 6, kind: ItemIds.Planks },
    ];

    for (const c of cases) {
      // Act
      const dwarf = spawnDwarf();
      const result = service.Give(dwarf, ItemIds.Planks, c.qty);

      // Assert — identical to the pure-rule matrix (CGD-03); the dwarf shape
      // gains carriedItem/carriedCount but stays slotless (REG-02).
      expect(result).toEqual({ accepted: c.accepted, rejected: c.rejected });
      expect(dwarf.carriedItem).toBe(c.kind);
      expect(dwarf.carriedCount).toBe(c.count);
      expect((dwarf as any).inventory).toBeUndefined();
      expect((dwarf as any).GetSlots).toBeUndefined();
      expect((dwarf as any).Add).toBeUndefined();
      expect((dwarf as any).Remove).toBeUndefined();
    }
  });

  it('DWF-11: Give a different kind while carrying — rejected whole, state unchanged (AC-1, R3)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 3);

    // Act
    const result = service.Give(dwarf, ItemIds.Stone, 2);

    // Assert
    expect(result).toEqual({ accepted: 0, rejected: 2 });
    expect(dwarf.carriedItem).toBe(ItemIds.Planks);
    expect(dwarf.carriedCount).toBe(3);
  });

  it('DWF-12: Take decrements, clamps to carried, clears the kind at 0 (AC-1/AC-3)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 6);

    // Act
    const partial = service.Take(dwarf, ItemIds.Planks, 2);
    const over = service.Take(dwarf, ItemIds.Planks, 10);

    // Assert — 4 left, then the over-request clamps to 4 and clears.
    expect(partial).toEqual({ removed: 2, missing: 0 });
    expect(over).toEqual({ removed: 4, missing: 6 });
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('DWF-13: Deposit happy path — counts reflect on BOTH sides (AC-2, D5)', () => {
    // Arrange — dwarf carrying Wood 6, a built house.
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 6);
    const house = buildTinyHouse();

    // Act
    const result = service.Deposit(dwarf, house, 6);

    // Assert
    expect(result).toEqual({ moved: 6 });
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
    expect(service.Count(house, ItemIds.Planks)).toBe(6);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Planks, count: 6, status: SlotStatus.Partial });
  });

  it('DWF-14: Deposit duplication guard — over-request clamps to carried; the building never receives more than the dwarf releases (R1, AC-2)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 6);
    const house = buildTinyHouse();

    // Act — request 10 against 6 carried.
    const result = service.Deposit(dwarf, house, 10);

    // Assert — the building received exactly 6, never more.
    expect(result).toEqual({ moved: 6 });
    expect(service.Count(house, ItemIds.Planks)).toBe(6);
    expect(dwarf.carriedCount).toBe(0);
    expect(dwarf.carriedItem).toBeNull();
  });

  it('DWF-15: Deposit no-loss through the seam gate — unbuilt target costs the dwarf nothing (R4, AC-2)', () => {
    // Arrange — dwarf carrying Wood 4, an UNBUILT TinyHouse (state 0).
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 4);
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));
    expect(unbuilt.state).toBe(0);

    // Act
    const result = service.Deposit(dwarf, unbuilt, 4);

    // Assert — the state < 4 gate comes from Add, not a dwarf-side copy; the
    // dwarf keeps everything.
    expect(result).toEqual({ moved: 0 });
    expect(dwarf.carriedItem).toBe(ItemIds.Planks);
    expect(dwarf.carriedCount).toBe(4);
    expect(service.GetBuildingStock(unbuilt).every(slot => slot.count === 0)).toBe(true);
  });

  it('DWF-16: Deposit partial room — building capacity clamps the move, dwarf keeps the remainder (AC-2 edge, D5)', () => {
    // Arrange — a built TinyHouse (2 slots) pre-filled to leave Wood room 4:
    // slot 0 Wood 60 (partial, 4 room), slot 1 Stone 64 (foreign, full). Wood
    // can only stack in a Wood slot or an EMPTY slot — the foreign partial
    // slot gives it nothing, so slot 0's partial room is the whole capacity.
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 6);
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Planks, 60);
    service.Add(house, ItemIds.Stone, 64);

    // Act — carrying 6, depositing 6: the room is 4.
    const result = service.Deposit(dwarf, house, 6);

    // Assert — no loss on a partial move: the dwarf keeps 2 (kind kept).
    expect(result).toEqual({ moved: 4 });
    expect(dwarf.carriedItem).toBe(ItemIds.Planks);
    expect(dwarf.carriedCount).toBe(2);
    expect(service.Count(house, ItemIds.Planks)).toBe(64);
    expect(service.Count(house, ItemIds.Stone)).toBe(64);
    expect(service.GetBuildingStock(house)[0]).toEqual({ itemType: ItemIds.Planks, count: 64, status: SlotStatus.Full });
  });

  it('DWF-17: Withdraw happy path — counts reflect on both sides (AC-3, D6)', () => {
    // Arrange — built house stocked Wood 9, empty dwarf.
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Planks, 9);

    // Act
    const result = service.Withdraw(dwarf, house, ItemIds.Planks, 5);

    // Assert
    expect(result).toEqual({ moved: 5 });
    expect(dwarf.carriedItem).toBe(ItemIds.Planks);
    expect(dwarf.carriedCount).toBe(5);
    expect(service.Count(house, ItemIds.Planks)).toBe(4);
  });

  it('DWF-18: Withdraw capacity clamp — a nearly-full dwarf takes only the remaining room (R1, AC-3)', () => {
    // Arrange — dwarf at 4 of 6; house stocked 9.
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 4);
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Planks, 9);

    // Act — request 5: capacity 2 wins over stock 9.
    const result = service.Withdraw(dwarf, house, ItemIds.Planks, 5);

    // Assert — the dwarf ends AT the limit, never above it.
    expect(result).toEqual({ moved: 2 });
    expect(dwarf.carriedCount).toBe(DWARF_CARRY_LIMIT);
    expect(service.Count(house, ItemIds.Planks)).toBe(7);
  });

  it('DWF-19: Withdraw stock clamp — over-request clamps to the available stock (AC-3)', () => {
    // Arrange — built house holding only Wood 3.
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Planks, 3);

    // Act
    const result = service.Withdraw(dwarf, house, ItemIds.Planks, 5);

    // Assert
    expect(result).toEqual({ moved: 3 });
    expect(dwarf.carriedCount).toBe(3);
    expect(service.Count(house, ItemIds.Planks)).toBe(0);
  });

  it('DWF-20: Withdraw kind rule — a different kind while carrying moves nothing (AC-1/AC-3, R3)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 2);
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Stone, 8);

    // Act
    const result = service.Withdraw(dwarf, house, ItemIds.Stone, 3);

    // Assert — both sides unchanged.
    expect(result).toEqual({ moved: 0 });
    expect(dwarf.carriedItem).toBe(ItemIds.Planks);
    expect(dwarf.carriedCount).toBe(2);
    expect(service.Count(house, ItemIds.Stone)).toBe(8);
  });

  it('DWF-21: Withdraw from an unbuilt building — empty stock reports all missing, moves 0 (D6 documented behavior)', () => {
    // Arrange — unbuilt TinyHouse: no stock was ever accepted.
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    const unbuilt = new TinyHouse(new Vector3(0, 0, 0));

    // Act
    const result = service.Withdraw(dwarf, unbuilt, ItemIds.Planks, 5);

    // Assert — the Remove seam reports the shortage; the dwarf stays empty.
    expect(result).toEqual({ moved: 0 });
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('DWF-22: qty <= 0 no-ops — Deposit and Withdraw with 0 and negative move nothing (AC-1/AC-3)', () => {
    // Arrange — a built house with stock and a carrying dwarf.
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 3);
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Stone, 5);

    // Act + Assert
    expect(service.Deposit(dwarf, house, 0)).toEqual({ moved: 0 });
    expect(service.Deposit(dwarf, house, -4)).toEqual({ moved: 0 });
    expect(service.Withdraw(dwarf, house, ItemIds.Stone, 0)).toEqual({ moved: 0 });
    expect(service.Withdraw(dwarf, house, ItemIds.Stone, -2)).toEqual({ moved: 0 });
    expect(dwarf.carriedItem).toBe(ItemIds.Planks);
    expect(dwarf.carriedCount).toBe(3);
    expect(service.Count(house, ItemIds.Stone)).toBe(5);
    expect(service.Count(house, ItemIds.Planks)).toBe(0);
  });

  it('DWF-23: Deposit while carrying nothing — { moved: 0 } (early return)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const dwarf = spawnDwarf();
    const house = buildTinyHouse();

    // Act + Assert
    expect(service.Deposit(dwarf, house, 5)).toEqual({ moved: 0 });
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
    expect(service.Count(house, ItemIds.Planks)).toBe(0);
  });

  it('DWF-24: never-throws sweep — every op against empty/full/unbuilt/wrong-kind/qty-0 combinations (AC-1/AC-3)', () => {
    // Arrange — the op × state sweep from the risk register.
    const service = InventoryService.Instance;
    const built = buildTinyHouse();
    const unbuilt = new TinyHouse(new Vector3(5, 5, 0));
    const kinds = [ItemIds.Planks, ItemIds.Stone, ItemIds.Food];
    const qtys = [0, 1, 5, 7, 12];

    // Act + Assert — no combination may throw; every result is the plain
    // report shape.
    for (const building of [built, unbuilt]) {
      for (const kind of kinds) {
        for (const qty of qtys) {
          const emptyDwarf = spawnDwarf();
          expect(() => service.Give(emptyDwarf, kind, qty)).not.toThrow();
          expect(() => service.Take(emptyDwarf, kind, qty)).not.toThrow();
          expect(() => service.Deposit(emptyDwarf, building, qty)).not.toThrow();
          expect(() => service.Withdraw(emptyDwarf, building, kind, qty)).not.toThrow();

          const fullDwarf = spawnDwarf();
          service.Give(fullDwarf, ItemIds.Planks, DWARF_CARRY_LIMIT);
          expect(() => service.Give(fullDwarf, kind, qty)).not.toThrow();
          expect(() => service.Withdraw(fullDwarf, building, kind, qty)).not.toThrow();
          expect(() => service.Deposit(fullDwarf, building, qty)).not.toThrow();
          expect(fullDwarf.carriedCount).toBeLessThanOrEqual(DWARF_CARRY_LIMIT);
          expect((fullDwarf.carriedCount === 0) === (fullDwarf.carriedItem === null)).toBe(true);
        }
      }
    }
  });
});

// CAV-019 REG-05: barrel wiring — the dwarfs barrel re-exports the pure
// carried-goods contract (public API for InventoryService and future CAV-023
// hauling jobs); CarriedBadge stays render-internal (architecture D8/D9).
describe('dwarfs barrel (CAV-019 REG-05)', () => {
  it('REG-05: DWARF_CARRY_LIMIT/GiveCarried/TakeCarried resolve from the barrel; CarriedBadge is NOT exported (D8/D9)', () => {
    // Arrange
    const barrel = require('_dwarfs/index');

    // Act + Assert
        expect(barrel.DWARF_CARRY_LIMIT).toBe(6);
    expect(typeof barrel.GiveCarried).toBe('function');
    expect(typeof barrel.TakeCarried).toBe('function');
    expect(barrel.CarriedBadge).toBeUndefined();
  });
});

// CAV-023 test design suite DTI: DepositToInventory — the dwarf → plain
// staging-inventory delivery (architecture D5). The Deposit composition
// minus the built-state gate: staging is an IInventory (not an IBuilding),
// so a site under construction accepts goods while buildings still only
// accept at state === 4. Clamp-first duplication guard composed with the
// delivered slot/64 rules; never throws.
describe('InventoryService.DepositToInventory (CAV-023 DTI)', () => {
  // A real dwarf through its constructor (the CAV-019 suite's spawn shape) —
  // the carried-goods fields live on the base entity.
  function spawnDwarf(): RedDwarf {
    return new RedDwarf(new Vector3(0, 0, 0), null);
  }

  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn() } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
    InventoryService.Setup();
  });

  it('DTI-01: deposits into an empty plain inventory — no built-state gate applies', () => {
    // Arrange — the staging is a bare Inventory domain object; no building,
    // no state — exactly the job-owned staging shape (architecture D2).
    const service = InventoryService.Instance;
    const staging = new Inventory(2);
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Bamboo, 6);

    // Act
    const result = service.DepositToInventory(dwarf, staging, 6);

    // Assert
    expect(result).toEqual({ moved: 6 });
    expect(staging.GetSlots()[0]).toEqual({ itemType: ItemIds.Bamboo, count: 6 });
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('DTI-02: deposits while the source building is under construction — staging never sees the state gate', () => {
    // Arrange — an *unbuilt* house beside a staging inventory: the dwarf
    // carries goods destined for the site's staging (not the house).
    const service = InventoryService.Instance;
    const unbuiltHouse = new TinyHouse(new Vector3(9, 9, 0));
    expect(unbuiltHouse.state).toBe(0);
    const staging = new Inventory(2);
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Stone, 4);

    // Act
    const result = service.DepositToInventory(dwarf, staging, 4);

    // Assert — the delivery works (a site MUST accept goods mid-build);
    // the unbuilt house's own inventory stays untouched.
    expect(result).toEqual({ moved: 4 });
    expect(staging.GetSlots()[0]).toEqual({ itemType: ItemIds.Stone, count: 4 });
    expect(service.Count(unbuiltHouse, ItemIds.Stone)).toBe(0);
  });

  it('DTI-03: clamps to the carried amount — staging never receives more than the dwarf releases (duplication guard)', () => {
    // Arrange
    const service = InventoryService.Instance;
    const staging = new Inventory(2);
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Bamboo, 3);

    // Act
    const result = service.DepositToInventory(dwarf, staging, 10);

    // Assert
    expect(result).toEqual({ moved: 3 });
    expect(staging.GetSlots()[0].count).toBe(3);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('DTI-04: a partial accept leaves the remainder carried — no loss on overflow', () => {
    // Arrange — the dwarf carries a full window of 6; the staging's single
    // slot holds 60, so exactly 4 more fit.
    const service = InventoryService.Instance;
    const staging = new Inventory(1);
    staging.Add(ItemIds.Planks, 60);
    const dwarf = spawnDwarf();
    service.Give(dwarf, ItemIds.Planks, 6);

    // Act
    const result = service.DepositToInventory(dwarf, staging, 6);

    // Assert — the free capacity landed; the remainder stays carried.
    expect(result).toEqual({ moved: 4 });
    expect(staging.GetSlots()[0].count).toBe(64);
    expect(dwarf.carriedItem).toBe(ItemIds.Planks);
    expect(dwarf.carriedCount).toBe(2);
  });

  it('DTI-05: carrying nothing or qty <= 0 moves nothing; the never-throws sweep holds', () => {
    // Arrange
    const service = InventoryService.Instance;
    const staging = new Inventory(1);
    const emptyDwarf = spawnDwarf();
    const carryingDwarf = spawnDwarf();
    service.Give(carryingDwarf, ItemIds.Stone, 5);

    // Act + Assert
    expect(service.DepositToInventory(emptyDwarf, staging, 5)).toEqual({ moved: 0 });
    expect(service.DepositToInventory(carryingDwarf, staging, 0)).toEqual({ moved: 0 });
    expect(service.DepositToInventory(carryingDwarf, staging, -2)).toEqual({ moved: 0 });
    expect(staging.GetSlots()[0].count).toBe(0);
    expect(carryingDwarf.carriedCount).toBe(5);
  });

  it('DTI-06: two carries stack into one partial slot — the domain Add slot rules hold', () => {
    // Arrange — two dwarfs each carry a leg of 6 into the same staging.
    const service = InventoryService.Instance;
    const staging = new Inventory(2);
    const first = spawnDwarf();
    const second = spawnDwarf();

    // Act
    service.Give(first, ItemIds.Bamboo, 6);
    service.DepositToInventory(first, staging, 6);
    service.Give(second, ItemIds.Bamboo, 6);
    service.DepositToInventory(second, staging, 6);

    // Assert — plain Add slot semantics: one partial stack, no waste.
        expect(staging.GetSlots()[0]).toEqual({ itemType: ItemIds.Bamboo, count: 12 });
  });
});

// CAV-017 test design suite 2 (T-IS-01..T-IS-06): CountWorldStock — the world
// aggregate read behind the placement prerequisite gate (architecture D2).
// Sums Count over EntityService.buildings with state === 4: built-state
// policy reuse, MainHouse boot-stock inclusion (the AC-4 boot reality),
// registry heterogeneity (plants), and the manual-sum consistency pin. The
// EntityService double carries a real `buildings` array, the seam the
// aggregate scans.
describe('InventoryService.CountWorldStock (CAV-017 IS)', () => {
  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn(), buildings: [] } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
  });

  it('T-IS-01: sums across two built buildings holding the same item (aggregation core)', () => {
    // Arrange — MainHouse born state 4; TinyHouse through the real Build path.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    const house = buildTinyHouse();
    service.Add(mainHouse, ItemIds.Bamboo, 5);
    service.Add(house, ItemIds.Bamboo, 7);
    ((EntityService as any).Instance.buildings as any[]).push(mainHouse, house);

    // Act
    const total = service.CountWorldStock(ItemIds.Bamboo);

    // Assert
    expect(total).toBe(12);
  });

  it('T-IS-02: excludes buildings with state < 4 — under construction holds nothing countable', () => {
    // Arrange — a building forced below state 4 AFTER being stocked: the
    // aggregate filter, not the Add gate, is what excludes it here.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    service.Add(mainHouse, ItemIds.Planks, 9);
    ((EntityService as any).Instance.buildings as any[]).push(mainHouse);
    expect(service.CountWorldStock(ItemIds.Planks)).toBe(9);

    // Act — the building drops out of the built set.
    mainHouse.state = 2;

    // Assert
    expect(service.CountWorldStock(ItemIds.Planks)).toBe(0);
  });

  it('T-IS-03: returns 0 for an empty registry or an item nobody holds', () => {
    // Arrange
    const service = setupService();
    const house = buildTinyHouse();
    ((EntityService as any).Instance.buildings as any[]).push(house);

    // Act + Assert
    expect(service.CountWorldStock(ItemIds.Steel)).toBe(0);
    ((EntityService as any).Instance.buildings as any[]).length = 0;
    expect(service.CountWorldStock(ItemIds.Bamboo)).toBe(0);
  });

  it('T-IS-04: includes the MainHouse boot stock - ApplyStartingGoods gives Bamboo 128 / Stone 32 / Logs 64 / Planks 40 / Bricks 32 (CAV-027 + CAV-040)', () => {
    // Arrange — the exact WorldRuntime boot sequence: construct, then apply.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    service.ApplyStartingGoods(mainHouse);
    ((EntityService as any).Instance.buildings as any[]).push(mainHouse);

    // Act + Assert — the aggregate the gate reads at boot; these values are
    // what open the small-tier gates without any player action.
    expect(service.CountWorldStock(ItemIds.Bamboo)).toBe(128);
    expect(service.CountWorldStock(ItemIds.Stone)).toBe(32);
    expect(service.CountWorldStock(ItemIds.Log)).toBe(64);
        expect(service.CountWorldStock(ItemIds.Planks)).toBe(40);
    expect(service.CountWorldStock(ItemIds.Brick)).toBe(32);
  });

  it('T-IS-05: plants in the registry contribute 0 and never throw (registry heterogeneity)', () => {
    // Arrange — Bamboo (0-slot inventory, state 0) beside a built house.
    const service = setupService();
    const plant = new Bamboo(new Vector3(0, 0, 0));
    const house = buildTinyHouse();
    service.Add(house, ItemIds.Stone, 3);
    ((EntityService as any).Instance.buildings as any[]).push(plant, house);

    // Act + Assert
    expect(service.CountWorldStock(ItemIds.Stone)).toBe(3);
    expect(service.CountWorldStock(ItemIds.Bamboo)).toBe(0);
  });

  it('T-IS-06: consistency — CountWorldStock equals the manual sum of Count over state === 4 fixtures', () => {
    // Arrange — two built + one unbuilt building, mixed stock.
    const service = setupService();
    const mainHouse = new MainHouse(new Vector3(0, 0, 0));
    const built = buildTinyHouse();
    const unbuilt = new TinyHouse(new Vector3(5, 5, 0));
    service.Add(mainHouse, ItemIds.Bamboo, 128);
    service.Add(built, ItemIds.Bamboo, 10);
    service.Add(built, ItemIds.Stone, 4);
    ((EntityService as any).Instance.buildings as any[]).push(mainHouse, built, unbuilt);

    // Act
    const buildings = (EntityService as any).Instance.buildings as any[];
    const manualBamboo = buildings.reduce((sum, b) => b.state === 4 ? sum + service.Count(b, ItemIds.Bamboo) : sum, 0);
    const manualStone = buildings.reduce((sum, b) => b.state === 4 ? sum + service.Count(b, ItemIds.Stone) : sum, 0);

    // Assert — the aggregate is the single policy point, not a divergent copy.
    expect(service.CountWorldStock(ItemIds.Bamboo)).toBe(manualBamboo);
    expect(service.CountWorldStock(ItemIds.Stone)).toBe(manualStone);
    expect(service.CountWorldStock(ItemIds.Bamboo)).toBe(138);
  });
});
