import { MapService, InventoryService } from '_services/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';
import { StoreCarriedGoodsGoal } from './StoreCarriedGoodsGoal';
import { ItemIds } from '_utilities/Enums';
import { DWARF_CARRY_LIMIT } from '_entities/dwarfs/CarriedGoods';

// CAV-028 tunables (architecture D4): one stone per two completed dig
// cells (Q3 resolved: a section IS one fully dug cave cell), and the digger
// breaks off for a delivery trip when carried stones reach the inventory limit (Q1 resolved: the
// destination is the nearest storage house or MainHouse — never the Stoneworks' input
// slots; the Stoneworks worker owns the collect leg). Plain data, colocated
// with the seam owner — manipulable by test fixtures.
export const DIG_CELLS_PER_STONE = 2;
export const STONE_TRIP_THRESHOLD = DWARF_CARRY_LIMIT;

export class DigGoal extends CompositeGoal {
  target: Vector3;
  startPosition: Vector3;
  digProgress: number = 0;
  lastDig: number = 0;
  direction: number;
  starting: boolean = true;
  // CAV-028 (architecture D5): the delivery-interrupt state. Once a cell
  // completes with >= STONE_TRIP_THRESHOLD stones carried, delivering turns
  // true and the StoreCarriedGoodsGoal trip owns the sub-goal stack until
  // the hands have drained. While true, the dig/reactivate branches below
  // are bypassed entirely — the already-freed cell is never re-walked or
  // re-dug (TC-DG8). Keeping this goal uncompleted reserves the dig job for
  // the whole trip (LifeGoal pops the goal the frame completed=true — the
  // no-job-release reservation model), and completion defers until hands
  // are empty so WhatsNext dispatches the next task only after delivery.
  private delivering: boolean = false;

  constructor(dwarf: IDwarf, target: Vector3, startPosition: Vector3) {
    super(dwarf, 'Dig');
    this.target = target;
    this.startPosition = startPosition;
    this.direction = this.startPosition.x > this.target.x ? -1 : 1;
    this.state = 12;
  }

  Activate() {
    super.Activate();

    // CAV-028 (architecture D5): while delivering, never push a fresh walk
    // leg for the dig site — the store trip is in the stack (TC-DG8's
    // bypass guard; the legacy pre-dug guard below stays for dig starts).
    if (this.delivering) {
      this.completed = false;
      return;
    }

    let from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;

    this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, this.startPosition)));
    this.completed = MapService.Instance.IsFree(this.target);
  }

  GetName(): string {
    if (this.subGoals.Size() > 0) {
      return super.GetName();
    } else if (this.starting) {
      return 'DigDown';
    } else {
      return this.direction < 0 ? 'DigLeft' : 'DigRight';
    }
  }

  GetCaveTexture(): number {
    if (this.direction > 0) {
      return 160 + this.digProgress / 14;
    } else {
      return 144 + this.digProgress / 14;
    }
  }

  Dig() {
    this.digProgress += 1;
    this.lastDig = 0;
    this.state += 1;
    if (this.state > 14)
      this.state = 0;
    if (this.state > 0 && this.state < 4) {
      this.dwarf.position.x += this.direction * 0.025;
      MapService.Instance.UpdateCaveTextureOnPosition(this.target, this.GetCaveTexture());
    }
  }

  Run(delta: number): Vector3 {
    let returnValue = super.Run(delta);

    // CAV-028 (architecture D5): the delivery state — the store trip runs
    // on the stack; this goal completes only once the hands have drained.
    // Wait-poll semantics ride inside StoreCarriedGoodsGoal (no storage
    // with capacity -> it re-polls in place, AC-2; the badge keeps showing
    // the stones — honest simulation).
    if (this.delivering) {
      this.completed = this.dwarf.carriedCount === 0;
      return returnValue;
    }

    if (this.completed && ((this.direction > 0 && this.dwarf.position.x >= this.startPosition.x) ||
      (this.direction < 0 && this.dwarf.position.x <= this.startPosition.x))) {
      this.lastDig += delta;

      if (this.starting && this.lastDig > 0.5) {
        this.lastDig = 0;
        this.state += this.direction * -1;
        if (this.state < 10 || this.state > 14) {
          this.starting = false;
          this.state = 0;
        }
      } else if (!this.starting && this.lastDig > 0.2) {
        this.Dig();
      }

      this.completed = this.digProgress === 140;
      if (this.completed) {
        MapService.Instance.Free(this.target, 1, 1);

        // CAV-028 (architecture D4): the once-per-cell completion seam.
        // The tally lives on the dwarf (persisting across cells, tasks and
        // jobs — AC-1) and increments exactly here, never on walks or
        // interrupted digs (TC-DG11). Every 2nd completed cell grants
        // exactly 1 stone into the carried goods (Give rejects a foreign
        // kind whole — never throws, TC-DG7).
        this.dwarf.dugCells += 1;
        if (this.dwarf.dugCells % DIG_CELLS_PER_STONE === 0) {
          InventoryService.Instance.Give(this.dwarf, ItemIds.Stone, 1);
        }

        // Once this dig cell is complete, haul any carried goods before the
        // dig job is allowed to continue. This covers both partial loads and
        // the full carry limit; StoreCarriedGoodsGoal waits until a storage
        // or MainHouse has capacity, then the digger resumes with empty hands.
        if (this.dwarf.carriedItem === ItemIds.Stone && this.dwarf.carriedCount > 0) {
          this.delivering = true;
          this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
          this.completed = false;
        }
      }
    } else if (this.completed) {
      this.Activate();
    }

    return returnValue;
  }
}
