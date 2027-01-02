import { Vector3 } from 'three';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (Building.test / Plant.test) — importing the factories leaf first leaves
// Factory extending an unfinished re-export.
import { TextureService, EntityService, MapService } from '_services/index';
import { Factory } from './Factory';
import { Woodworks } from './Woodworks';
import { GetSlotCount } from '_buildings/index';

// CAV-034 test design suite FTY-034: the factory-family marker. Factory.tsx
// joins the jest coverage pool this story (architecture D5 — the ratchet
// rule), so the suite exercises the base-constructor behavior end to end:
// the marker, the inherited operational flag/setter, the dormant worker
// lists (CAV-027 Open Decision 3 — untouched, pinned as untouched), the
// worker-capability surface, and the texture-boundary CreateMaterial.
// Only the TextureService boundary is doubled (the Storage.test precedent).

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
    GetMineConstructionTexture: jest.fn(() => fakeTexture),
    GetMineTexture: jest.fn(() => fakeTexture),
  };
  return { calls };
}

// A minimal concrete Factory — the abstract base is exercised directly
// (the Building.test TestBuilding precedent).
class TestFactory extends Factory {
  constructor() {
    super('Woodworks', new Vector3(0, 0, 0), 3, 5, 1, 16);
  }
}

describe('Factory family base (CAV-034 FTY-034)', () => {
  beforeEach(() => {
    setupTextureDouble();
    (EntityService as any).Instance = { GetSeedCells: jest.fn(() => []), EnqueueSeed: jest.fn() } as any;
    (MapService as any).Instance = { CanPlace: jest.fn(() => false) } as any;
  });

  it('FTY-034-01: carries the isFactory family marker (the isMine precedent, D5)', () => {
    // Arrange + Act
    const factory = new TestFactory();

    // Assert — the panel's canToggle reads exactly this flag.
    expect(factory.isFactory).toBe(true);
  });

  it('FTY-034-02: inherits the operational flag defaulting On with a working setter (D1)', () => {
    // Arrange + Act
    const factory = new TestFactory();

    // Assert — base default true; the setter flips it; flipping back restores.
    expect(factory.isOperational).toBe(true);
    factory.SetOperational(false);
    expect(factory.isOperational).toBe(false);
    factory.SetOperational(true);
    expect(factory.isOperational).toBe(true);
  });

  it('FTY-034-03: routes the catalogue name through the base constructor (slot attach point intact)', () => {
    // Arrange + Act
    const factory = new TestFactory();

    // Assert — the super(name, ...) call still reaches the inventory
    // attach point keyed on the catalogue name (Woodworks = 4 slots).
    expect(factory.name).toBe('Woodworks');
    expect(factory.inventory.slotCount).toBe(GetSlotCount('Woodworks'));
  });

  it('FTY-034-04: the worker-capability surface stays distinct from the dormant lists', () => {
    // Arrange — a factory and two dwarf-shaped ids (Add/Remove never touch
    // dwarf members — the STG-13 storage precedent).
    const factory = new TestFactory();
    const dwarf1 = { id: 1 } as any;
    const dwarf2 = { id: 2 } as any;
    const dwarf3 = { id: 3 } as any;

    // Act
    factory.Add(dwarf1);
    factory.Add(dwarf2);
    factory.Remove(dwarf1);
    factory.Remove(dwarf3); // absent — no-op

    // Assert — the list contract, the no-op safety, and the dormant gate.
    expect(factory.workers).toEqual([dwarf2]);
    expect(factory.GetLimit()).toBe(0); // state 0 → 0
    factory.state = 4;
    expect(factory.GetLimit()).toBe(16);
  });

  it('FTY-034-05: CreateMaterial routes the per-state texture request through the boundary (STG-17 precedent)', () => {
    // Arrange — the boundary double records (name, state) calls.
    const { calls } = setupTextureDouble();
    const factory = new TestFactory();

    // Act — materialize the mesh (state 0), then walk to state 4.
    factory.BuildObject();
    for (let i = 0; i < 4; i++) {
      factory.Build(factory.buildTotal / 4);
    }

    // Assert — the override called the state-aware texture API; the leaf
    // Woodworks paints its processing frames through the same service.
    expect(calls).toContainEqual({ name: 'Woodworks', state: 0 });
    expect(calls).toContainEqual({ name: 'Woodworks', state: 4 });
    expect(factory.state).toBe(4);
  });

  it('FTY-034-06: a concrete leaf inherits the marker and the flag (Woodworks parity)', () => {
    // Arrange + Act
    const woodworks = new Woodworks(new Vector3(0, 0, 0));

    // Assert — every future Factory subclass is toggleable by inheritance.
    expect(woodworks.isFactory).toBe(true);
    expect(woodworks.isOperational).toBe(true);
  });
});
