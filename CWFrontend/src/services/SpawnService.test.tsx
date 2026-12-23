import { Vector3 } from 'three';
import { SpawnService } from './SpawnService';
import { EntityService } from '_services/index';
import { DwarfFactory } from '_factories/index';
import { MainHouse } from '_houses/index';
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

function makeMainHouse(x: number): MainHouse {
  // Real house — state 4, limit 10, door offset +1.5 on x.
  return new MainHouse(new Vector3(x, 64, 0));
}

function stubEntityService(houses: MainHouse[]) {
  (EntityService as any).Instance = {
    houses,
    dwarfs: [] as IDwarf[],
    AddDwarf: jest.fn((dwarf: IDwarf) => { (EntityService as any).Instance.dwarfs.push(dwarf); }),
  } as any;
}

describe('SpawnService home assignment (CAV-026 SP)', () => {
  beforeEach(() => {
    (DwarfFactory.Build as jest.Mock).mockClear();
    (DwarfFactory.Build as jest.Mock).mockImplementation(() => ({ home: null } as unknown as IDwarf));
  });

  it('SP-01: assigns the nearest eligible house — dwarf.home set, residence registered exactly once, factory receives the house (AC 1, R5)', () => {
    // Arrange — spawn at the far house's door: the near house (door 101.5 →
    // floor-cell 101) is nearer to the spawn point than the far one (201.5).
    const near = makeMainHouse(100);
    const far = makeMainHouse(200);
    stubEntityService([far, near]); // registry order ≠ distance order

    const service = new SpawnService(new Vector3(101, 64, 0));

    // Act
    service.TrySpawn();

    // Assert — the factory received the house (pass-through, D3)…
    expect(DwarfFactory.Build).toHaveBeenCalledTimes(1);
    expect((DwarfFactory.Build as jest.Mock).mock.calls[0][2]).toBe(near);

    // …and the returned dwarf was registered in the residence of that house
    // exactly once (the capacity invariant — residence is populated now).
    const dwarf = EntityService.Instance.dwarfs[0];
    expect(near.residence).toContain(dwarf);
    expect(near.residence).toHaveLength(1);
    expect(far.residence).toHaveLength(0);
  });

  it('SP-02: capacity accounting — a full house is skipped, the next eligible one is chosen (AC 1, R8)', () => {
    // Arrange — house A at its limit (10 residents), house B with one seat.
    const full = makeMainHouse(100);
    for (let i = 0; i < full.GetLimit(); i++) {
      full.Add({ home: null } as unknown as IDwarf);
    }
    const spare = makeMainHouse(200);
    stubEntityService([full, spare]);

    const service = new SpawnService(new Vector3(101, 64, 0));

    // Act
    service.TrySpawn();

    // Assert — the full house was never selected or registered into.
    expect(DwarfFactory.Build).toHaveBeenCalledTimes(1);
    expect((DwarfFactory.Build as jest.Mock).mock.calls[0][2]).toBe(spare);
    const dwarf = EntityService.Instance.dwarfs[0];
    expect(spare.residence).toContain(dwarf);
    expect(full.residence).toHaveLength(10);
  });

  it('SP-03: no eligible house — no dwarf is spawned, no crash (AC 2 edge, D3 guard)', () => {
    // Arrange — the only house is below completion (state 2 ⇒ GetLimit() 0).
    const unbuilt = makeMainHouse(100);
    unbuilt.state = 2;
    stubEntityService([unbuilt]);

    const service = new SpawnService(new Vector3(101, 64, 0));

    // Act
    service.TrySpawn();

    // Assert
    expect(DwarfFactory.Build).not.toHaveBeenCalled();
    expect(EntityService.Instance.dwarfs).toHaveLength(0);
    expect(unbuilt.residence).toHaveLength(0);
  });
});
