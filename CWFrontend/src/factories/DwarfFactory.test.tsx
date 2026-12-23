import { Vector3 } from 'three';
import { DwarfFactory } from './DwarfFactory';
import { RedDwarf, GreenDwarf, BlueDwarf } from '_dwarfs/index';
import { MainHouse } from '_houses/index';
import { IDwarf } from '_dwarfs/index';

// CAV-026 test design (D3): the factory is a pure constructor — the optional
// home is passed through to the dwarf kind unchanged, defaulting to null
// (registration lives in SpawnService, never here).

const HOUSE = () => new MainHouse(new Vector3(10, 64, 0));
const POSITION = () => new Vector3(1, 2, 0);

describe('DwarfFactory home pass-through (CAV-026 DF)', () => {
  it('DF-01: every dwarf kind receives the home (AC 1, D3)', () => {
    // Act + Assert — table-driven across ids 0..2 and the default fallthrough.
    const cases: Array<[number, any]> = [
      [0, RedDwarf],
      [1, GreenDwarf],
      [2, BlueDwarf],
      [99, RedDwarf], // default → case 0 body (RedDwarf)
    ];

    for (const [id, kind] of cases) {
      const house = HOUSE();
      const dwarf = DwarfFactory.Build(id, POSITION(), house);
      expect((dwarf as any).constructor).toBe(kind);
      expect(dwarf.home).toBe(house);
    }
  });

  it('DF-02: no home argument defaults to null (back-compat, D3)', () => {
    // Act
    const dwarf = DwarfFactory.Build(1, POSITION());

    // Assert
    expect(dwarf.home).toBeNull();
  });

  it('DF-03: explicit null home is accepted (SpawnService guard parity)', () => {
    // Act
    const dwarf: IDwarf = DwarfFactory.Build(2, POSITION(), null);

    // Assert
    expect(dwarf.home).toBeNull();
  });
});
