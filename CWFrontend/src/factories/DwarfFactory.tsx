import { Vector3 } from 'three';
import { IDwarf, RedDwarf, GreenDwarf, BlueDwarf } from '_dwarfs/index';
import { IHouse } from '_houses/index';

class DwarfFactory {
  // CAV-026 (architecture D3): optional home pass-through — SpawnService is
  // the only production caller; the factory stays a pure constructor (no
  // house registration here).
  public static Build(dwarfId: number, position: Vector3, home: IHouse | null = null): IDwarf {
    let dwarf: IDwarf;

    switch(dwarfId) {
      default:
      case 0:
        dwarf = new RedDwarf(position, home);
      break;
      case 1:
        dwarf = new GreenDwarf(position, home);
      break;
      case 2:
        dwarf = new BlueDwarf(position, home);
      break;
    }

    return dwarf;
  }
}

export { DwarfFactory };
