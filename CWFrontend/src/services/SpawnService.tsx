import { Vector3 } from 'three';
import { EntityService } from '.';
import { IHouse } from '_houses/index';
import { DwarfFactory } from '_factories/index';

class SpawnService {
  position: Vector3;
  status: number = Infinity;

  public static Instance: SpawnService;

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

    let totalPop = 0;

    EntityService.Instance.houses.forEach(house => {
      if (house.name !== 'MainHouse') {
        totalPop += house.GetLimit();
      }
    });

    if (EntityService.Instance.dwarfs.length < totalPop) {
      let home = this.FindHome();
      let dwarfId = Math.floor(Math.random() * 3);
      let dwarf = DwarfFactory.Build(dwarfId, this.position.clone(), home);
      if (home !== null) {
        home.Add(dwarf);
      }
      EntityService.Instance.AddDwarf(dwarf);
    } else if (totalPop === 0 && EntityService.Instance.dwarfs.length === 0) {
      // With no eligible house yet, allow one homeless dwarf to exist. It
      // retries FindHome on every spawn tick until a completed house is
      // available.
      let dwarfId = Math.floor(Math.random() * 3);
      let dwarf = DwarfFactory.Build(dwarfId, this.position.clone(), null);
      EntityService.Instance.AddDwarf(dwarf);
    }
  }

  Tick(delta: number) {
    if (this.status > 30) {
      this.TrySpawn();
      this.status = 0;
    } else {
      this.status += delta;
    }
  }
}

export { SpawnService };
