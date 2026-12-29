import { MapService } from '_services/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';
import { IBuilding } from '_buildings/index';
import { InventoryService } from '_services/index';
import { ProductionRecipe, PRODUCTION_WAIT_REPOLL_SECONDS, GetStartThreshold } from '_buildings/inventory/ProductionRecipes';
import { Mine } from '_buildings/mines/Mine';
import { FindNearestStorageWithStock } from './GoodsSourceFinder';
import { CollectGoodsGoal } from './CollectGoodsGoal';
import { DepositGoodsGoal } from './DepositGoodsGoal';
import { WithdrawGoodsGoal } from './WithdrawGoodsGoal';
import { StoreCarriedGoodsGoal } from './StoreCarriedGoodsGoal';
import { DWARF_CARRY_LIMIT } from '_dwarfs/index';

// CAV-027 (architecture D7): the Woodworks worker's cycle — one composite
// goal re-decided at every bounded boundary. Each phase pushes its legs LIFO
// (the DeliverGoodsGoal convention); the goal completes at each phase
// boundary so LifeGoal.WhatsNext re-enters at least every SECONDS_PER_LOG —
// the CAV-026 tiredness check keeps firing and a tired worker still sleeps
// (architecture D8; the timed 30 s per-log advance itself lives on the
// building's Tick, which survives all goal churn).
//
// Phases in priority order:
//   0. Neutralize hands — carrying anything other than the input kind is
//      stored first (a freshly assigned dwarf carrying Bamboo must not wedge
//      the cycle; Deposit refuses a kind switch, Withdraw refuses a mismatch).
//   1. Haul — when the output cannot fit the next log's planks, drain it to
//      the nearest storage: withdraw at the door, store, repeat per trip.
//   2. Fetch — when input has room and stock exists somewhere: collect at the
//      nearest stock-holding building, deposit at the door (storage-mediated
//      per architecture D3 — trees stay the log origin via the existing
//      harvest pipeline, which this goal never touches).
//   3. Process — input holds a log and the output can accept its planks:
//      walk to the door cell and hold; the building's Tick advances the
//      30 s per-log clock only while this dwarf stands inside the footprint.
//   4. Bounded wait — no logs anywhere (or a full output with no capacity
//      anywhere): hold PRODUCTION_WAIT_REPOLL_SECONDS, then complete so
//      WhatsNext re-decides on live stock. Idle, never stuck (AC-4).
export class OperateProductionGoal extends CompositeGoal {
  building: IBuilding;
  recipe: ProductionRecipe;

  constructor(dwarf: IDwarf, building: IBuilding, recipe: ProductionRecipe) {
    super(dwarf, 'Haul');

    this.building = building;
    this.recipe = recipe;
  }

  // The quantized door cell — every walk target and the deposit/withdraw
  // action cell (doors sit on fractional offsets; the SleepGoal quantization
  // precedent; the path graph holds integer cells only).
  private DoorCell(): Vector3 {
    const door = this.building.GetDoorPosition();
    door.x = Math.floor(door.x);
    door.y = Math.floor(door.y);
    return door;
  }

  // CAV-030 (architecture D5): the production-latch read for the park/hold
  // conditions. Returns true when the building requires no threshold (the
  // burst default - every landed factory) or when a threshold building's
  // latch is engaged. The contract the goal relies on: a threshold building
  // only advances its clock while its latch is engaged, so a disengaged
  // latch means "parking here produces nothing" (the below-threshold
  // stuck-worker bug this amendment removes).
    private IsProductionEngaged(): boolean {
    // CAV-032: a depleted mine never parks a worker for processing - the
    // production clock is switched off for good, so parking would idle the
    // dwarf inside a mine that can no longer produce.
    if ((this.building as Mine).depleted === true) {
      return false;
    }

    const threshold = GetStartThreshold(this.recipe);
    if (threshold <= 1) {
      return true;
    }

    const mine = this.building as Mine;
    return mine.productionEngaged === true;
  }

  // True when the dwarf stands inside the building footprint (the
  // EntityService.GetBuildingAt cell-containment convention).
  private IsInsideFootprint(): boolean {
    const cellX = Math.floor(this.dwarf.position.x);
    const cellY = Math.floor(this.dwarf.position.y);
    return cellX >= Math.floor(this.building.position.x) &&
      cellX < Math.floor(this.building.position.x) + this.building.width &&
      cellY >= Math.floor(this.building.position.y) &&
      cellY < Math.floor(this.building.position.y) + this.building.height;
  }

  Activate(): void {
    super.Activate();

    const service = InventoryService.Instance;
    const inputItem = this.recipe.inputItem;
    const outputItem = this.recipe.outputItem;

    const from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;
    const doorCell = this.DoorCell();

    // Phase 0 — neutralize wrong-kind hands (robustness, never a stuck state).
    if (this.dwarf.carriedItem !== null && this.dwarf.carriedItem !== inputItem) {
      this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
      this.completed = false;
      return;
    }

    const outputRoomForNextYield = service.CanAccept(this.building, outputItem, this.recipe.outputPerInput);
    const inputStock = service.Count(this.building, inputItem);
    const inputRoom = service.CanAccept(this.building, inputItem, DWARF_CARRY_LIMIT);
    const outputStock = service.Count(this.building, outputItem);

    // CAV-032: a depleted mine's only work is the haul-out closure - drain
    // the produced ore and the leftover fuel Logs into a storage house.
    const depleted = (this.building as Mine).depleted === true;

    // Phase 1 — haul: the output cannot fit the next log's planks, or it
    // still holds planks that must move while nothing can be processed.
    // CAV-032: a depleted mine hauls its ore out unconditionally - no
    // further production can ever make room for it again.
    const mustHaul = depleted ||
      outputRoomForNextYield < this.recipe.outputPerInput ||
      (outputStock > 0 && inputStock === 0 && inputRoom === 0);

    if (mustHaul && outputStock > 0) {
      // LIFO: the store leg runs last, the withdraw-at-door leg first.
      this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
      this.subGoals.Push(new WithdrawGoodsGoal(this.dwarf, this.building, outputItem, DWARF_CARRY_LIMIT, doorCell));
      this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, doorCell)));
      this.completed = false;
      return;
    }
    // Phase 1b (CAV-032) - depleted fuel drain: the mine no longer burns
    // Logs, so its leftover fuel is plain goods. Withdraw the rest and let
    // the store goal place it in the nearest storage with capacity - the
    // input kind is no longer reserved for this building's input slots.
    if (depleted && inputStock > 0) {
      this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
      this.subGoals.Push(new WithdrawGoodsGoal(this.dwarf, this.building, inputItem, DWARF_CARRY_LIMIT, doorCell));
      this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, doorCell)));
      this.completed = false;
      return;
    }

    // Phase 2 — fetch: input has room and some building holds stock.
    // CAV-032: never fetch for a depleted mine - refilling a closed mine
    // would strand the goods in a building that cannot use them.
    if (!depleted && inputRoom > 0 && FindNearestStorageWithStock(inputItem, this.dwarf.position)) {
      const tripQty = Math.min(DWARF_CARRY_LIMIT, inputRoom);
      // LIFO: the deposit-at-door leg runs last, the collect trip first.
      this.subGoals.Push(new DepositGoodsGoal(this.dwarf, this.building, inputItem, doorCell));
      this.subGoals.Push(new CollectGoodsGoal(this.dwarf, inputItem, tripQty, doorCell));
      this.completed = false;
      return;
    }

    // Phase 3 — process: a log is in the input, the output can take the
    // next yield, and (CAV-030) the production latch is engaged - parking
    // inside a below-threshold mine that never produces while fetchable
    // logs sit elsewhere is the stuck-worker bug the latch check removes;
    // the fetch phase above builds the input toward the threshold instead.
    // Park at the door cell; the building's Tick does the timed work
    // while the dwarf is inside. The hold ends at the next boundary (or
    // when the conditions flip).
    if (inputStock > 0 && outputRoomForNextYield >= this.recipe.outputPerInput && this.IsProductionEngaged()) {
      this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, doorCell)));
      this.completed = false;
      return;
    }

    // Phase 4 — bounded wait: no fetchable stock (and nothing to haul).
    // Hold a bounded repoll window, then complete so WhatsNext re-decides.
    this.holdSeconds = PRODUCTION_WAIT_REPOLL_SECONDS;
    this.completed = false;
  }

  holdSeconds: number = 0;
  private holding: boolean = false;
  private elapsedHold: number = 0;

  Run(delta: number): Vector3 {
    if (!this.active)
      this.Activate();

    // Bounded-wait hold: park in place, never scan per frame (the SleepGoal
    // hold shape). Completion re-enters WhatsNext for a fresh decision.
    if (this.holdSeconds > 0) {
      this.elapsedHold += delta;
      if (this.elapsedHold >= this.holdSeconds) {
        this.completed = true;
      }
      return new Vector3(0, 0, 0);
    }

    const returnValue = super.Run(delta);

    // Every phase completes at its boundary — including mid-process flips
    // (output filled up, input emptied by the building's Tick). The hold
    // shape: once the walk drained and the dwarf stands at the door with
    // processing preconditions holding, stay put until they break or the
    // per-log clock completes a log.
    if (this.completed && !this.holding) {
      if (this.ShouldHoldAtDoor()) {
        this.holding = true;
        this.completed = false;
      }
    } else if (this.holding) {
      const service = InventoryService.Instance;
      // CAV-030: the hold also breaks when the production latch disengages
      // (a threshold mine whose input emptied under the worker) - the next
      // decision fetches toward the threshold instead of idling inside.
      const stillProcessable = service.Count(this.building, this.recipe.inputItem) > 0 &&
        service.CanAccept(this.building, this.recipe.outputItem, this.recipe.outputPerInput) >= this.recipe.outputPerInput &&
        this.IsProductionEngaged();
      if (!this.IsInsideFootprint() || !stillProcessable) {
        // Conditions flipped (log processed out, output filled, dwarf pushed
        // off the footprint): hand control back to WhatsNext immediately.
        this.completed = true;
      } else if (service.Count(this.building, this.recipe.inputItem) !== this.lastInputStock) {
        // A log boundary just crossed (the building consumed a log): report
        // completion so WhatsNext re-decides the next phase.
        this.lastInputStock = service.Count(this.building, this.recipe.inputItem);
        this.completed = true;
      } else {
        this.completed = false;
      }
    }

    return returnValue;
  }

  private lastInputStock: number = -1;

  // True when the walk drained with the dwarf at the door cell and the
  // processing preconditions hold — the hold phase of the process cycle.
  private ShouldHoldAtDoor(): boolean {
    const service = InventoryService.Instance;
    const atDoor = this.dwarf.position.x === this.DoorCell().x &&
      this.dwarf.position.y === this.DoorCell().y;
    if (!atDoor) {
      return false;
    }

    const inputStock = service.Count(this.building, this.recipe.inputItem);
    const outputRoom = service.CanAccept(this.building, this.recipe.outputItem, this.recipe.outputPerInput);
    if (inputStock > 0 && outputRoom >= this.recipe.outputPerInput && this.IsProductionEngaged()) {
      this.lastInputStock = inputStock;
      return true;
    }
    return false;
  }
}
