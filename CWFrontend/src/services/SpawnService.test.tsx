import { Vector3 } from 'three';
import { SpawnService } from './SpawnService';
import { EntityService } from '_services/index';
import { DwarfFactory } from '_factories/index';
import { HugeHouse, IHouse, MainHouse, TinyHouse } from '_houses/index';
import { IDwarf } from '_dwarfs/index';

// CAV-026 test design suite SP (SP-01..SP-03): home assignment is spawn
// policy (architecture D3) — nearest eligible completed house, registration
// via house.Add (the capacity invariant), and the never-spawn-homeless guard.
// House doubles use the real MainHouse shape (GetLimit/state-4/residence/
// GetDoorPosition) per the test design's doubles rules; the seam doubles are
// EntityService and DwarfFactory.
jest.mock('_factories/index', () => ({
  DwarfFactory: { Build: jest.fn(() => ({ home: null } as unknown as IDwarf)) },
}));

function makeHouse(x: number): TinyHouse {
  // Real completed house — state 4 and door offset +1.5 on x.
  const house = new TinyHouse(new Vector3(x, 64, 0));
  house.state = 4;
  return house;
}

function stubEntityService(houses: IHouse[]) {
  (EntityService as any).Instance = {
    houses,
    dwarfs: [] as IDwarf[],
    AddDwarf: jest.fn((dwarf: IDwarf) => { (EntityService as any).Instance.dwarfs.push(dwarf); }),
  } as any;
}

describe('SpawnService home assignment (CAV-026 SP)', () => {
  beforeEach(() => {
    (DwarfFactory.Build as jest.Mock).mockClear();
    (DwarfFactory.Build as jest.Mock).mockImplementation(
      (_id: number, _position: Vector3, home: IHouse | null) => ({ home } as unknown as IDwarf),
    );
  });

  it('SP-01: assigns the nearest eligible house — dwarf.home set, residence registered exactly once, factory receives the house (AC 1, R5)', () => {
    // Arrange — spawn at the far house's door: the near house (door 101.5 →
    // floor-cell 101) is nearer to the spawn point than the far one (201.5).
    const near = makeHouse(100);
    const far = makeHouse(200);
    stubEntityService([far, near]); // registry order ≠ distance order

    const service = new SpawnService(new Vector3(101, 64, 0));

    // Act
    service.TrySpawn();

    // Assert — the factory received the house (pass-through, D3)…
    expect(DwarfFactory.Build).toHaveBeenCalledTimes(1);
    expect((DwarfFactory.Build as jest.Mock).mock.calls[0][2]).toBe(near);

    // …and the returned dwarf was registered in the residence of that house
    // according to capacity (remaining dwarfs are homeless).
    const dwarf = EntityService.Instance.dwarfs[0];
    expect(near.residence).toContain(dwarf);
    expect(near.residence).toHaveLength(1);
    expect(far.residence).toHaveLength(0);
    expect(EntityService.Instance.dwarfs).toHaveLength(1);
  });

  it('SP-02: capacity accounting — a full house is skipped, the next eligible one is chosen (AC 1, R8)', () => {
    // Arrange — house A at its limit (5 residents), house B with seats.
    const full = makeHouse(100);
    for (let i = 0; i < full.GetLimit(); i++) {
      full.Add({ home: null } as unknown as IDwarf);
    }
    const spare = makeHouse(200);
    stubEntityService([full, spare]);

    const service = new SpawnService(new Vector3(101, 64, 0));

    // Act
    service.TrySpawn();

    // Assert — the full house was never selected or registered into.
    expect(DwarfFactory.Build).toHaveBeenCalledTimes(1);
    expect((DwarfFactory.Build as jest.Mock).mock.calls[0][2]).toBe(spare);
    const dwarf = EntityService.Instance.dwarfs[0];
    expect(spare.residence).toContain(dwarf);
    expect(full.residence).toHaveLength(full.GetLimit());
  });

  it('SP-03: no eligible house — spawn one homeless dwarf per interval (AC 2 edge)', () => {
    // Arrange — the only house is below completion (state 2 ⇒ GetLimit() 0).
    const unbuilt = makeHouse(100);
    unbuilt.state = 2;
    stubEntityService([unbuilt]);

    const service = new SpawnService(new Vector3(101, 64, 0));

    // Act
    service.TrySpawn();

    // Assert
    expect(DwarfFactory.Build).toHaveBeenCalledTimes(1);
    expect((DwarfFactory.Build as jest.Mock).mock.calls[0][2]).toBeNull();
    expect(EntityService.Instance.dwarfs).toHaveLength(1);
    expect(EntityService.Instance.dwarfs.every(dwarf => dwarf.home === null)).toBe(true);
    expect(unbuilt.residence).toHaveLength(0);
  });

  it('SP-04: main house is never assigned as a dwarf home', () => {
    const main = new MainHouse(new Vector3(100, 64, 0));
    stubEntityService([main]);

    const service = new SpawnService(new Vector3(101, 64, 0));
    service.TrySpawn();

    expect(DwarfFactory.Build).toHaveBeenCalledTimes(1);
    expect((DwarfFactory.Build as jest.Mock).mock.calls[0][2]).toBeNull();
    expect(main.residence).toHaveLength(0);
  });

  it('SP-05: an existing homeless dwarf is assigned when a completed house becomes available', () => {
    const house = makeHouse(200);
    stubEntityService([house]);
    const homeless = { home: null } as unknown as IDwarf;
    EntityService.Instance.dwarfs.push(homeless);

    const service = new SpawnService(new Vector3(101, 64, 0));
    service.TrySpawn();

    expect(homeless.home).toBe(house);
    expect(house.residence).toContain(homeless);
  });

  it('SP-06: population grows beyond ten only when bed capacity supports it', () => {
    const huge = new HugeHouse(new Vector3(200, 64, 0));
    huge.state = 4;
    stubEntityService([huge]);

    const service = new SpawnService(new Vector3(101, 64, 0));
    for (let i = 0; i < huge.GetLimit(); i++) {
      service.TrySpawn();
    }

    expect(EntityService.Instance.dwarfs).toHaveLength(huge.GetLimit());
    expect(huge.residence).toHaveLength(huge.GetLimit());
  });

  it('SP-07: Tick spawns at thirty-second intervals', () => {
    stubEntityService([]);
    const service = new SpawnService(new Vector3(101, 64, 0));
    service.status = 0;

    service.Tick(29);
    expect(DwarfFactory.Build).not.toHaveBeenCalled();

    service.Tick(1);
    expect(DwarfFactory.Build).toHaveBeenCalledTimes(1);
  });
});
