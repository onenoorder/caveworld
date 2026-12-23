import { Vector3 } from 'three';
import { EntityService } from '.';
import { IHouse } from '_houses/index';
import { DwarfFactory } from '_factories/index';

class SpawnService {
  position: Vector3;
  status: number = Infinity;

  public static Instance: SpawnService;
  public static readonly DEFAULT_DWARF_COUNT = 10;
  public static readonly SPAWN_INTERVAL = 30;

  constructor(position: Vector3) {
    this.position = position;

    SpawnService.Instance = this;
  }

  // CAV-026 (architecture D3): home assignment is spawn policy. Among the
  // houses with free capacity (GetLimit() - residence.length > 0, which
  // already encodes "completed, state 4"), excluding the MainHouse, pick the
  // one whose door is nearest to the spawn door; the strict comparison keeps
  // registry order on ties (deterministic).
  FindHome(): IHouse | null {
    let home: IHouse | null = null;
    let homeDistance = Infinity;

    EntityService.Instance.houses.forEach(house => {
      if (house.name !== 'MainHouse' && house.GetLimit() - house.residence.length > 0) {
        let distance = house.GetDoorPosition().distanceTo(this.position);
        if (distance < homeDistance) {
          home = house;
          homeDistance = distance;
        }
      }
    });

    return home;
  }

  TrySpawn() {
    // Existing homeless dwarfs keep looking each spawn tick. As soon as an
    // eligible non-main house has a free residence slot, assign them.
    EntityService.Instance.dwarfs.forEach(dwarf => {
      if (dwarf.home === null) {
        const home = this.FindHome();
        if (home !== null) {
          dwarf.home = home;
          home.Add(dwarf);
        }
      }
    });

    let bedCapacity = 0;

    EntityService.Instance.houses.forEach(house => {
      if (house.name !== 'MainHouse') {
        bedCapacity += house.GetLimit();
      }
    });

    // The player starts with ten dwarfs. Beds determine only whether the
    // population can grow beyond that default: homeless dwarfs never make
    // additional population slots, and the MainHouse is intentionally excluded.
    const targetPopulation = Math.max(
      SpawnService.DEFAULT_DWARF_COUNT,
      bedCapacity,
    );

    if (EntityService.Instance.dwarfs.length < targetPopulation) {
      const home = this.FindHome();
      let dwarfId = Math.floor(Math.random() * 3);
      let dwarf = DwarfFactory.Build(dwarfId, this.position.clone(), home);
      if (home !== null) {
        home.Add(dwarf);
      }
      EntityService.Instance.AddDwarf(dwarf);
    }
  }

  Tick(delta: number) {
    this.status += delta;
    if (this.status >= SpawnService.SPAWN_INTERVAL) {
      this.TrySpawn();
      this.status = Number.isFinite(this.status)
        ? this.status - SpawnService.SPAWN_INTERVAL
        : 0;
    }
  }
}

export { SpawnService };
