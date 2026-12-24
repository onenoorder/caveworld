import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses require cycle from the services side first is the established
// convention (Building.test / InventoryService.test) — importing the storages
// barrel before the services barrel leaves Storage extending an unfinished
// re-export.
import { TextureService, EntityService, MapService, InventoryService } from '_services/index';
import { SmallStorageHouse, MediumStorageHouse, BigStorageHouse } from '_storages/index';
import { GetSlotCount, SlotView, SlotStatus } from '_buildings/index';
import { BuildingFactory } from '_factories/index';
import { BuildingIds, ItemIds } from '_utilities/Enums';

// CAV-018 test design (STG-01..STG-17): the storage-scoped slice on top of the
// CAV-022 foundation — factory slot wiring for the three storage types, the
// InventoryService seam (Add/Remove/Transfer/Count/CanAccept/GetBuildingStock)
// against storages (the call shape CAV-019/CAV-023 will use), the built-state
// gate both sides, the storageLimit removal pin, and the worker-capability
// surface (GetLimit/Add/Remove dwarf) kept distinct from item capacity.
// Real BuildingFactory, real storage subclasses, real InventoryService — only
// the TextureService boundary is doubled (Build()/BuildObject() transitions).

function setupTextureDouble() {
  const fakeTexture = { dispose: jest.fn() } as any;
  const calls: { name: string, state: number }[] = [];
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn((name: string, state: number) => {
      calls.push({ name, state });
      return fakeTexture;
    }),
  };
  return { fakeTexture, calls };
}

// A minimal IDwarf double — Storage.Add/Remove never touch dwarf members, so
// an id is enough (test design §2, verified fact #2).
function makeDwarf(id: number) {
  return { id } as any;
}

// Factory-construct a storage, materialize its mesh, and drive the real Build
// path to state 4 (buildTotal = height*width*10 = 40/80/120 for Small/Medium/
// Big; buildTotal/4 per call walks the 25/50/75/100% thresholds exactly — no
// float drift, test design fact #3).
function buildStorage(buildingId: BuildingIds): any {
  const building = BuildingFactory.Build(buildingId, new Vector3(0, 0, 0)) as any;
  building.BuildObject();
  const buildTotal = building.buildTotal;
  for (let i = 0; i < 4; i++) {
    building.Build(buildTotal / 4);
  }
  expect(building.state).toBe(4);
  return building;
}

// Factory-fresh (unbuilt, state 0) — the gate's "before" side.
function makeUnbuiltStorage(buildingId: BuildingIds): any {
  return BuildingFactory.Build(buildingId, new Vector3(0, 0, 0)) as any;
}

const STORAGE_TYPES: { id: BuildingIds, name: string, slotCount: number, maxWorkers: number, capacity: number }[] = [
  { id: BuildingIds.SmallStorageHouse, name: 'SmallStorageHouse', slotCount: 12, maxWorkers: 2, capacity: 768 },
  { id: BuildingIds.MediumStorageHouse, name: 'MediumStorageHouse', slotCount: 24, maxWorkers: 4, capacity: 1536 },
  { id: BuildingIds.BigStorageHouse, name: 'BigStorageHouse', slotCount: 48, maxWorkers: 6, capacity: 3072 },
];

describe('Storage houses (CAV-018 STG)', () => {
  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn() } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
    InventoryService.Setup();
  });

  // STG-01 — AC-1: the placement seam's slot outcome for all three storages.
  it('STG-01: BuildingFactory.Build wires each storage to its configured slot count (12/24/48)', () => {
    STORAGE_TYPES.forEach(({ id, name, slotCount }) => {
      // Arrange + Act — the placement flow's construction output
      // (PlacementService.TryBuild → BuildingFactory.Build is covered by the
      // EntityService/FTY suites; the factory output is the AC-1 pin).
      const storage = BuildingFactory.Build(id, new Vector3(0, 0, 0));

      // Assert — slotCount matches the config lookup AND the literal value;
      // every slot starts empty.
      expect(storage.inventory.slotCount).toBe(GetSlotCount(name));
      expect(storage.inventory.slotCount).toBe(slotCount);
      const slots = storage.inventory.GetSlots();
      expect(slots).toHaveLength(slotCount);
      for (const slot of slots) {
        expect(slot.itemType).toBeNull();
        expect(slot.count).toBe(0);
      }
    });
  });

  // STG-02 — AC-1: the direct-construction path after the D1 ctor change.
  it('STG-02: direct construction yields the same slot counts — the ctor refactor guards both paths', () => {
    // Arrange + Act — the D1-modified public ctors (no capacity argument).
    const small = new SmallStorageHouse(new Vector3(0, 0, 0));
    const medium = new MediumStorageHouse(new Vector3(0, 0, 0));
    const big = new BigStorageHouse(new Vector3(0, 0, 0));

    // Assert — the subclass super(name, ...) call still routes the catalogue
    // name the config is keyed on; a name typo or arity slip shows up here.
    expect(small.inventory.slotCount).toBe(12);
    expect(medium.inventory.slotCount).toBe(24);
    expect(big.inventory.slotCount).toBe(48);
  });

  // STG-03 — AC-2: partial-first allocation, asserted by slot index.
  it('STG-03: Add fills the partial matching slot first — one slot at 20, then 64 before an empty slot is touched', () => {
    // Arrange — a built SmallStorageHouse (12 slots, state 4).
    const service = InventoryService.Instance;
    const storage = buildStorage(BuildingIds.SmallStorageHouse);

    // Act — two same-type adds stack in one slot; a third fills the partial
    // to the 64 cap before any empty slot is used.
    const first = service.Add(storage, ItemIds.Stone, 10);
    const second = service.Add(storage, ItemIds.Stone, 10);
    const third = service.Add(storage, ItemIds.Stone, 60);

    // Assert — slot 0: 20 after the first two adds, 64 after the third; slot
    // 1 takes only the 16 that did not fit the partial; slot 2 stays empty.
    expect(first).toEqual({ accepted: 10, rejected: 0 });
    expect(second).toEqual({ accepted: 10, rejected: 0 });
    expect(third).toEqual({ accepted: 60, rejected: 0 });
    const slots = service.GetBuildingStock(storage);
    expect(slots[0]).toEqual({ itemType: ItemIds.Stone, count: 64, status: SlotStatus.Full });
    expect(slots[1]).toEqual({ itemType: ItemIds.Stone, count: 16, status: SlotStatus.Partial });
    expect(slots[2]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    expect(service.Count(storage, ItemIds.Stone)).toBe(80);
  });

  // STG-04 — AC-2: a second item type never enters a partial slot.
  it('STG-04: a second item type lands in an empty slot — a partial Stone slot is never entered by Wood', () => {
    // Arrange — built Small with a partial Stone slot and 11 empties.
    const service = InventoryService.Instance;
    const storage = buildStorage(BuildingIds.SmallStorageHouse);
    service.Add(storage, ItemIds.Stone, 30);

    // Act — a foreign type add.
    const result = service.Add(storage, ItemIds.Planks, 5);

    // Assert — Wood occupies the first EMPTY slot (index 1); the Stone
    // partial at index 0 is untouched; the remainder contract holds.
    expect(result).toEqual({ accepted: 5, rejected: 0 });
    expect(result.accepted + result.rejected).toBe(5);
    const slots = service.GetBuildingStock(storage);
    expect(slots[0]).toEqual({ itemType: ItemIds.Stone, count: 30, status: SlotStatus.Partial });
    expect(slots[1]).toEqual({ itemType: ItemIds.Planks, count: 5, status: SlotStatus.Partial });

    // Act again — saturate every slot: 11 Stone into the Stone partial +
    // Stone empties... first fill Stone: partial room 34 + 10 empty slots ×
    // 64; then fill the remaining room with Wood. Then all 12 slots are
    // Stone/Wood full: a further Wood add has nowhere to go.
    service.Add(storage, ItemIds.Stone, 674); // 34 partial room + 640 empty = 674 → Stone fills slots 0 and 2..11
    service.Add(storage, ItemIds.Planks, 59); // Wood partial 5 → 64
    const overflow = service.Add(storage, ItemIds.Planks, 3);

    // Assert — full storage rejects the new add entirely, still loss-free.
    expect(overflow).toEqual({ accepted: 0, rejected: 3 });
    expect(overflow.accepted + overflow.rejected).toBe(3);
    expect(service.Count(storage, ItemIds.Planks)).toBe(64);
    expect(service.Count(storage, ItemIds.Stone)).toBe(704);
  });

  // STG-05 — AC-2: 64 clamp + multi-slot spread + remainder on a full add.
  it('STG-05: adding 800 Stone to an empty built Small accepts 768 across all 12 slots, rejects 32', () => {
    // Arrange
    const service = InventoryService.Instance;
    const storage = buildStorage(BuildingIds.SmallStorageHouse);

    // Act — over-capacity single add.
    const result = service.Add(storage, ItemIds.Stone, 800);

    // Assert — every one of the 12 slots exactly 64; nothing dropped.
    expect(result).toEqual({ accepted: 768, rejected: 32 });
    expect(result.accepted + result.rejected).toBe(800);
    expect(service.Count(storage, ItemIds.Stone)).toBe(768);
    const stock = service.GetBuildingStock(storage);
    expect(stock).toHaveLength(12);
    for (const view of stock) {
      expect(view).toEqual({ itemType: ItemIds.Stone, count: 64, status: SlotStatus.Full });
    }
  });

  // STG-06 — AC-2/AC-5: derived capacity pin per type — proves no other
  // capacity number gates anything (the removed storageLimit is gone).
  it('STG-06: CanAccept on an empty built storage equals slotCount × 64 for each type (768/1536/3072)', () => {
    STORAGE_TYPES.forEach(({ id, capacity }) => {
      // Arrange — built, empty.
      const service = InventoryService.Instance;
      const storage = buildStorage(id);

      // Act — a deliberately absurd request to read total capacity.
      const free = service.CanAccept(storage, ItemIds.Stone, 9999);

      // Assert — the derived number, not any stored capacity field.
      expect(free).toBe(capacity);
    });
  });

  // STG-07 — AC-3: Remove decrements in index order and clears type at 0.
  it('STG-07: Remove decrements across slots in index order; a slot clears its type only at count 0', () => {
    // Arrange — Stone 30 (slot 0) + 20 (slot 1) on a built Small.
    const service = InventoryService.Instance;
    const storage = buildStorage(BuildingIds.SmallStorageHouse);
    service.Add(storage, ItemIds.Stone, 64);
    service.Add(storage, ItemIds.Stone, 20);
    service.Remove(storage, ItemIds.Stone, 34);
    const slots = service.GetBuildingStock(storage);
    expect(slots[0]).toEqual({ itemType: ItemIds.Stone, count: 30, status: SlotStatus.Partial });
    expect(slots[1]).toEqual({ itemType: ItemIds.Stone, count: 20, status: SlotStatus.Partial });

    // Act — 35 out of 50: slot 0 drains fully (type cleared), slot 1 → 15.
    const result = service.Remove(storage, ItemIds.Stone, 35);

    // Assert — decrement order, type-clearing at 0, remainder zero.
    expect(result).toEqual({ removed: 35, missing: 0 });
    const after = service.GetBuildingStock(storage);
    expect(after[0]).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    expect(after[1]).toEqual({ itemType: ItemIds.Stone, count: 15, status: SlotStatus.Partial });
    expect(service.Count(storage, ItemIds.Stone)).toBe(15);
  });

  // STG-08 — AC-3: removal beyond stock reports the missing remainder.
  it('STG-08: Remove beyond stock reports the shortage; counts never go negative', () => {
    // Arrange — stock 15 Stone.
    const service = InventoryService.Instance;
    const storage = buildStorage(BuildingIds.SmallStorageHouse);
    service.Add(storage, ItemIds.Stone, 15);

    // Act — request 100.
    const result = service.Remove(storage, ItemIds.Stone, 100);

    // Assert — everything available is removed; the rest is missing; no
    // slot ever holds a negative count or loses its type above 0.
    expect(result).toEqual({ removed: 15, missing: 85 });
    expect(service.Count(storage, ItemIds.Stone)).toBe(0);
    const slots = service.GetBuildingStock(storage);
    for (const slot of slots) {
      expect(slot.count).toBeGreaterThanOrEqual(0);
      expect(slot).toEqual({ itemType: null, count: 0, status: SlotStatus.Empty });
    }
  });

  // STG-09 — AC-4: the built-state gate, both sides, all three types.
  it('STG-09: unbuilt rejects everything; after the Build walk to state 4 the same calls accept', () => {
    STORAGE_TYPES.forEach(({ id, slotCount }) => {
      // Arrange — factory-fresh (state 0).
      const service = InventoryService.Instance;
      const unbuilt = makeUnbuiltStorage(id);
      expect(unbuilt.state).toBe(0);

      // Act — gate's reject side.
      const rejected = service.Add(unbuilt, ItemIds.Planks, 10);
      const free = service.CanAccept(unbuilt, ItemIds.Planks, 10);
      const stock = service.GetBuildingStock(unbuilt);

      // Assert — nothing accepted, reads still work (empty slots).
      expect(rejected).toEqual({ accepted: 0, rejected: 10 });
      expect(free).toBe(0);
      expect(stock).toHaveLength(slotCount);
      expect(stock.every(slot => slot.count === 0)).toBe(true);

      // Act — gate's accept side: the real Build path to state 4.
      const built = buildStorage(id);
      const accepted = service.Add(built, ItemIds.Planks, 10);

      // Assert — per slot rules now.
      expect(accepted).toEqual({ accepted: 10, rejected: 0 });
      expect(service.Count(built, ItemIds.Planks)).toBe(10);
    });
  });

  // STG-10 — AC-4: intermediate states reject too — pins state < 4, not just 0.
  it('STG-10: a storage at state 2 (half built) still rejects all adds', () => {
    // Arrange — drive two of the four thresholds (Small: 20/40 progress).
    const service = InventoryService.Instance;
    const storage = makeUnbuiltStorage(BuildingIds.SmallStorageHouse);
    storage.BuildObject();
    storage.Build(storage.buildTotal / 4);
    storage.Build(storage.buildTotal / 4);
    expect(storage.state).toBe(2);

    // Act
    const result = service.Add(storage, ItemIds.Stone, 5);
    const free = service.CanAccept(storage, ItemIds.Stone, 5);

    // Assert — the gate is "state === 4", so every intermediate state too.
    expect(result).toEqual({ accepted: 0, rejected: 5 });
    expect(free).toBe(0);
    expect(service.Count(storage, ItemIds.Stone)).toBe(0);
  });

  // STG-11 — AC-5: the removal pin at runtime (compile-time half is tsc).
  it('STG-11: storageLimit is gone at runtime from every storage type — no second capacity field exists', () => {
    // Arrange + Act — factory- and direct-constructed instances of all types.
    const instances: any[] = [
      makeUnbuiltStorage(BuildingIds.SmallStorageHouse),
      makeUnbuiltStorage(BuildingIds.MediumStorageHouse),
      makeUnbuiltStorage(BuildingIds.BigStorageHouse),
      new SmallStorageHouse(new Vector3(0, 0, 0)),
      new MediumStorageHouse(new Vector3(0, 0, 0)),
      new BigStorageHouse(new Vector3(0, 0, 0)),
    ];

    // Assert — the property is absent (in-operator: false for own and
    // inherited), and the interface no longer declares it.
    for (const instance of instances) {
      expect('storageLimit' in instance).toBe(false);
      expect(instance.storageLimit).toBeUndefined();
    }
  });

  // STG-12 — AC-5: GetLimit is worker capacity, both branches, per type —
  // independent of item capacity.
  it('STG-12: GetLimit() is 0 below state 4 and maxWorkers (2/4/6) at state 4 — independent of stock', () => {
    STORAGE_TYPES.forEach(({ id, maxWorkers, capacity }) => {
      // Arrange — unbuilt, then built and fully saturated with goods.
      const service = InventoryService.Instance;
      const unbuilt = makeUnbuiltStorage(id);
      const built = buildStorage(id);
      service.Add(built, ItemIds.Stone, capacity); // saturate item capacity

      // Act + Assert — worker capacity both branches; saturation changes
      // nothing (the two capacities never interact).
      expect(unbuilt.GetLimit()).toBe(0);
      expect(built.GetLimit()).toBe(maxWorkers);
      expect(service.Count(built, ItemIds.Stone)).toBe(capacity);
    });
  });

  // STG-13 — D2: the worker surface — the retained capability is exercised.
  it('STG-13: worker Add/Remove manage the workers array; removing an absent dwarf is a no-op; arrays are isolated per instance', () => {
    // Arrange — two storages, three dwarfs.
    const storageA = makeUnbuiltStorage(BuildingIds.SmallStorageHouse);
    const storageB = makeUnbuiltStorage(BuildingIds.SmallStorageHouse);
    const dwarf1 = makeDwarf(1);
    const dwarf2 = makeDwarf(2);
    const dwarf3 = makeDwarf(3);

    // Act — assign to A, remove one, try removing a never-assigned dwarf.
    storageA.Add(dwarf1);
    storageA.Add(dwarf2);
    storageA.Remove(dwarf1);
    storageA.Remove(dwarf3);
    storageB.Add(dwarf3);

    // Assert — exact array membership; splice hit the right index; the
    // no-op removal left the array untouched; B's array is its own.
    expect(storageA.workers).toEqual([dwarf2]);
    expect(storageB.workers).toEqual([dwarf3]);
    expect(storageA.workers).not.toBe(storageB.workers);
  });

  // STG-14 — seam pin: Transfer between two built storages — the exact call
  // shape CAV-019/CAV-023 will make.
  it('STG-14: Transfer between storages moves min(qty, targetCapacity, sourceStock); unbuilt endpoints move nothing', () => {
    // Arrange — two built Small storages: source 100 Stone, target 36 Stone
    // (partial 36 → room 28 + 11 empties × 64 = 732 capacity).
    const service = InventoryService.Instance;
    const source = buildStorage(BuildingIds.SmallStorageHouse);
    const target = buildStorage(BuildingIds.MediumStorageHouse);
    service.Add(source, ItemIds.Stone, 100);
    service.Add(target, ItemIds.Stone, 36);

    // Act — request 100: target capacity 1500 (23 empties × 64 + 28 partial
    // room = 1500), source stock 100 → moves 100.
    const result = service.Transfer(source, target, ItemIds.Stone, 100);

    // Assert — happy path: everything moved, nothing created or lost.
    expect(result.moved).toBe(100);
    expect(service.Count(source, ItemIds.Stone)).toBe(0);
    expect(service.Count(target, ItemIds.Stone)).toBe(136);

    // Act — capacity-clamped: a full (12×64 Stone) Small source and a target
    // with only 64 free... simplest constraint: target = the same saturated
    // Small, source = a Big with Stone; target Wood capacity 0. Instead pin
    // the constrained-target case with fresh storages.
    const constrainedSource = buildStorage(BuildingIds.BigStorageHouse);
    const constrainedTarget = buildStorage(BuildingIds.SmallStorageHouse);
    service.Add(constrainedSource, ItemIds.Planks, 1000);
    service.Add(constrainedTarget, ItemIds.Stone, 64 * 11); // 11 slots Stone, 1 empty
    const constrained = service.Transfer(constrainedSource, constrainedTarget, ItemIds.Planks, 100);

    // Assert — target Wood capacity = 1 empty slot × 64 → moves 64, source
    // keeps the remainder.
    expect(constrained.moved).toBe(64);
    expect(service.Count(constrainedSource, ItemIds.Planks)).toBe(1000 - 64);

    // Act — unbuilt target: nothing moves, source intact.
    const unbuiltTarget = makeUnbuiltStorage(BuildingIds.MediumStorageHouse);
    const toUnbuilt = service.Transfer(constrainedSource, unbuiltTarget, ItemIds.Planks, 10);

    // Assert
    expect(toUnbuilt.moved).toBe(0);
    expect(service.Count(constrainedSource, ItemIds.Planks)).toBe(936);

    // Act — unbuilt source: nothing to move.
    const unbuiltSource = makeUnbuiltStorage(BuildingIds.SmallStorageHouse);
    const fromUnbuilt = service.Transfer(unbuiltSource, target, ItemIds.Stone, 10);

    // Assert
    expect(fromUnbuilt.moved).toBe(0);
    expect(service.Count(target, ItemIds.Stone)).toBe(136);
  });

  // STG-15 — AC-3: GetBuildingStock consistency + snapshot isolation.
  it('STG-15: GetBuildingStock matches Count and mutating the snapshot cannot affect the storage', () => {
    // Arrange — built Small with 70 Wood.
    const service = InventoryService.Instance;
    const storage = buildStorage(BuildingIds.SmallStorageHouse);
    service.Add(storage, ItemIds.Planks, 70);

    // Act — read a snapshot and mutate it (array and objects).
    const snapshot: SlotView[] = service.GetBuildingStock(storage);
    const held = service.Count(storage, ItemIds.Planks);
    snapshot[0].count = 999;
    snapshot[0].itemType = null;
    snapshot[0].status = SlotStatus.Full;
    snapshot.push({ itemType: ItemIds.Stone, count: 5, status: SlotStatus.Partial });

    // Assert — the snapshot was consistent with Count at read time; every
    // mutation is invisible on a re-read: fresh views per call.
    expect(held).toBe(70);
    expect(snapshot).toHaveLength(13); // the pushed entry lives only in the snapshot
    const reRead = service.GetBuildingStock(storage);
    expect(reRead).toHaveLength(12);
    expect(reRead[0]).toEqual({ itemType: ItemIds.Planks, count: 64, status: SlotStatus.Full });
    expect(reRead[1]).toEqual({ itemType: ItemIds.Planks, count: 6, status: SlotStatus.Partial });
    expect(service.Count(storage, ItemIds.Planks)).toBe(70);
  });

  // STG-16 — AC-2: zero/negative quantities are loss-free no-ops through the
  // service seam.
  it('STG-16: zero and negative quantities are no-ops — accepted + rejected and removed + missing stay 0', () => {
    // Arrange — a built, empty Small.
    const service = InventoryService.Instance;
    const storage = buildStorage(BuildingIds.SmallStorageHouse);

    // Act
    const addZero = service.Add(storage, ItemIds.Stone, 0);
    const addNegative = service.Add(storage, ItemIds.Stone, -3);
    const removeZero = service.Remove(storage, ItemIds.Stone, 0);
    const removeNegative = service.Remove(storage, ItemIds.Stone, -3);

    // Assert — nothing moved, nothing rejected, nothing missing, and the
    // slots are untouched (still empty).
    expect(addZero).toEqual({ accepted: 0, rejected: 0 });
    expect(addZero.accepted + addZero.rejected).toBe(0);
    expect(addNegative).toEqual({ accepted: 0, rejected: 0 });
    expect(removeZero).toEqual({ removed: 0, missing: 0 });
    expect(removeNegative).toEqual({ removed: 0, missing: 0 });
    expect(service.Count(storage, ItemIds.Stone)).toBe(0);
    expect(service.GetBuildingStock(storage).every(slot => slot.count === 0)).toBe(true);
  });

  // STG-17 — D4: the sprite path pin — the storage's CreateMaterial override
  // routes per-state textures through the boundary (also the CreateMaterial
  // 100% carrier).
  it('STG-17: BuildObject routes the per-state texture request through the storage CreateMaterial override', () => {
    // Arrange — the boundary double records (name, state) calls.
    const { calls } = setupTextureDouble() as any;
    const storage = new SmallStorageHouse(new Vector3(0, 0, 0));

    // Act — materialize the mesh (state 0), then walk to state 4.
    storage.BuildObject();
    for (let i = 0; i < 4; i++) {
      storage.Build(storage.buildTotal / 4);
    }

    // Assert — the override called the state-aware texture API with the
    // storage's catalogue name and the starting state.
    expect(calls).toContainEqual({ name: 'SmallStorageHouse', state: 0 });
    expect(calls).toContainEqual({ name: 'SmallStorageHouse', state: 1 });
    expect(calls).toContainEqual({ name: 'SmallStorageHouse', state: 4 });
    expect(storage.state).toBe(4);
  });
});

// CAV-018 REG-02 (in-suite): the coverage pool addition is exercised by the
// 100% lines + functions gate this suite carries for the five storages files
// (Storage.tsx via STG-11..STG-13 + STG-17; the three subclass ctors via
// STG-01/STG-02; IStorage.tsx as a zero-counter interface). The full-suite
// gate run (npm test -- --watchAll=false --coverage) is the hard check.
