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
  // already encodes "completed, state 4"), pick the one whose door is
  // nearest to the spawn door; the strict comparison keeps registry order on
  // ties (deterministic).
  FindHome(): IHouse | null {
    let home: IHouse | null = null;
    let homeDistance = Infinity;

    EntityService.Instance.houses.forEach(house => {
      if (house.GetLimit() - house.residence.length > 0) {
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
    let totalPop = 0;

    EntityService.Instance.houses.forEach(house => {
      totalPop += house.GetLimit() - house.residence.length;
    });

    if (EntityService.Instance.dwarfs.length < totalPop) {
      let home = this.FindHome();

      // D3 guard: the spawn block only runs on an eligible house — a dwarf
      // is never spawned homeless; the capacity invariant stays local.
      if (home !== null) {
        let dwarfId = Math.floor(Math.random() * 3);
        let dwarf = DwarfFactory.Build(dwarfId, this.position.clone(), home);
        home.Add(dwarf);
        EntityService.Instance.AddDwarf(dwarf);
      }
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
