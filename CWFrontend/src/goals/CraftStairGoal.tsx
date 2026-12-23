import { MapService, EntityService } from '_services/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, FollowPathGoal, ConstructStairGoal, DigStairGoal, CollectGoodsGoal } from '_goals/index';
import { InventoryService } from '_services/index';
import { STAIR_TILE_GOODS } from '_buildings/inventory/ConstructionGoodsConfig';
import { DWARF_CARRY_LIMIT } from '_dwarfs/index';

export class CraftStairGoal extends CompositeGoal {
  target: Vector3;
  startPosition: Vector3;
  digProgress: number = 0;
  lastDig: number = 0;
  direction: number;
  starting: boolean = true;
  halfWayThere: boolean = false;

  constructor(dwarf: IDwarf, target: Vector3, startPosition: Vector3) {
    super(dwarf, 'Dig');
    this.target = target;
    this.startPosition = startPosition;
    this.direction = this.startPosition.y > this.target.y ? -1 : 1;
  }

  Activate() {
    super.Activate();

    let from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    this.subGoals.Push(new ConstructStairGoal(this.dwarf, this.target));
    this.subGoals.Push(new DigStairGoal(this.dwarf, this.target, this.startPosition));

    if (!EntityService.Instance.HasStair(this.startPosition)) {
      this.subGoals.Push(new ConstructStairGoal(this.dwarf, this.startPosition));
    }

    // CAV-023 (architecture D7): the supply fetch runs FIRST — pushed last on
    // the LIFO stack, after the walk push below. Condition: the builder must
    // carry Bamboo before the tile's dig/construct subgoals run — carrying a
    // different kind or an empty carry both trigger the fetch. The fetch
    // returns him to the stair start, so the walk leg short-circuits.
    // STAIR_TILE_GOODS is the single source of the material identity; the
    // fetch window is the CAV-019 carry limit, so multi-trip emerges
    // naturally for longer stairs.
    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, this.startPosition)));

    if (this.dwarf.carriedItem !== STAIR_TILE_GOODS.itemType || this.dwarf.carriedCount < STAIR_TILE_GOODS.count) {
      this.subGoals.Push(new CollectGoodsGoal(this.dwarf, STAIR_TILE_GOODS.itemType, DWARF_CARRY_LIMIT, this.startPosition));
    }

    this.completed = false;
  }

  // CAV-023 (architecture D7): one-shot consumption — the tile is built only
  // while carrying, and the material leaves the dwarf exactly when this
  // completed goal pops (CompositeGoal.Run calls Terminate before Pop).
  // InventoryService is the only writer on the carried goods (CAV-019).
  Terminate(): void {
    InventoryService.Instance.Take(this.dwarf, STAIR_TILE_GOODS.itemType, STAIR_TILE_GOODS.count);
    super.Terminate();
  }
}
