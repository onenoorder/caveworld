import { MapService } from '_services/index';
import { Vector3 } from 'three';
import { IDwarf } from '_entities/dwarfs/index';
import { CompositeGoal, FollowPathGoal } from '_goals/index';
import { IBuilding } from '_buildings/index';
import { InventoryService } from '_services/index';
import { ProductionRecipe, RecipeInput, PRODUCTION_WAIT_REPOLL_SECONDS, GetStartThreshold, GetRecipeInputs } from '_buildings/inventory/ProductionRecipes';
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
// boundary so LifeGoal.WhatsNext re-enters at least once per production
// cycle — the CAV-026 tiredness check keeps firing and a tired worker still
// sleeps (architecture D8; the timed per-cycle advance itself lives on the
// building's Tick, which survives all goal churn).
//
// CAV-031 (architecture D5): the cycle generalizes to N input kinds through
// the GetRecipeInputs normalization at construction — single-input recipes
// normalize to one entry at qtyPerCycle 1, so every landed cycle behaves
// byte-identically (the Woodworks/Mine suites stay green unmodified).
//
// Phases in priority order:
//   0. Neutralize hands — carrying anything outside the recipe's input-kind
//      set is stored first (a freshly assigned dwarf carrying Bamboo must
//      not wedge the cycle; Deposit refuses a kind switch, Withdraw refuses
//      a mismatch). Carrying an input kind is usable ("deposit what you
//      hold": the fetch pick prefers the carried kind, no store-then-refetch
//      round trip).
//   1. Haul — when the output cannot fit the next cycle's yield, drain it to
//      the nearest storage: withdraw at the door, store, repeat per trip
//      (the output side stays one kind per recipe).
//   2. Fetch — one input kind per trip (single-kind hands). Deterministic
//      pick: the carried input kind first when it has slot room, else the
//      first entry in recipe order short of its qtyPerCycle with world stock
//      (fills a cycle's needs before hoarding), else the first entry with
//      slot room and world stock (the hoarding continuation, the Woodworks
//      parity case). When the pick demands a kind the hands do not hold
//      (carried kind's slot full, another entry short), the carried goods
//      store first — the R7 anti-wedge. Storage-mediated per entry kind,
//      never from the producing building itself.
//   3. Process — every input entry holds its qtyPerCycle and the output can
//      accept the next yield: walk to the door cell and hold; the building's
//      Tick advances the per-cycle clock only while this dwarf stands inside
//      the footprint.
//   4. Bounded wait — no fetchable input anywhere (or a full output with no
//      capacity anywhere): hold PRODUCTION_WAIT_REPOLL_SECONDS, then
//      complete so WhatsNext re-decides on live stock. Idle, never stuck.
export class OperateProductionGoal extends CompositeGoal {
  building: IBuilding;
  recipe: ProductionRecipe;
  // CAV-031 (architecture D5): the recipe's input entries, normalized ONCE
  // at construction (never per frame — the read seam allocates one array,
  // so the per-frame phases read this field, not the seam).
  private recipeInputs: RecipeInput[];

  constructor(dwarf: IDwarf, building: IBuilding, recipe: ProductionRecipe) {
    super(dwarf, 'Haul');

    this.building = building;
    this.recipe = recipe;
    this.recipeInputs = GetRecipeInputs(recipe);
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

  // CAV-031 (architecture D5): every input entry at its per-cycle quantity —
  // the process-park precondition (the single-input `inputStock > 0` shape,
  // which normalizes to the same truth for qtyPerCycle 1).
  private AllInputsAtQuantity(service: InventoryService): boolean {
    for (const entry of this.recipeInputs) {
      if (service.Count(this.building, entry.item) < entry.qtyPerCycle) {
        return false;
      }
    }
    return true;
  }

  // CAV-031 (architecture D5): the deterministic fetch pick (phase 2). The
  // carried input kind first when it has slot room (deposit what you hold);
  // else the first entry in recipe order short of its qtyPerCycle with world
  // stock; else the first entry with slot room and world stock (hoarding
  // continuation). Null when no entry can be filled — the caller's wait or
  // park phases decide.
  private FindFetchEntry(service: InventoryService): RecipeInput | null {
    const carried = this.dwarf.carriedItem;
    if (carried !== null) {
      for (const entry of this.recipeInputs) {
        if (entry.item === carried &&
            service.CanAccept(this.building, entry.item, DWARF_CARRY_LIMIT) > 0 &&
            FindNearestStorageWithStock(entry.item, this.dwarf.position)) {
          return entry;
        }
      }
    }

    for (const entry of this.recipeInputs) {
      if (service.Count(this.building, entry.item) < entry.qtyPerCycle &&
          FindNearestStorageWithStock(entry.item, this.dwarf.position)) {
        return entry;
      }
    }

    for (const entry of this.recipeInputs) {
      if (service.CanAccept(this.building, entry.item, DWARF_CARRY_LIMIT) > 0 &&
          FindNearestStorageWithStock(entry.item, this.dwarf.position)) {
        return entry;
      }
    }

    return null;
  }

  Activate(): void {
    super.Activate();

    // CAV-034 (architecture D4): defensive top guard — a goal activating
    // against a building that went OFF completes immediately, handing
    // control back to WhatsNext, whose release branch detaches the dwarf.
    // No phase legs are pushed for an OFF building (no haul, no fetch, no
    // re-park).
    if (!(this.building.isOperational ?? true)) {
      this.completed = true;
      return;
    }

    const service = InventoryService.Instance;
    const outputItem = this.recipe.outputItem;

    const from = this.dwarf.position.clone();
    from.x = Math.floor(from.x);
    from.y = Math.floor(from.y);
    from.z = 0;
    const doorCell = this.DoorCell();

    // Phase 0 — neutralize hands carrying anything outside the input-kind
    // set (robustness, never a stuck state). Carrying an input kind stays:
    // the fetch pick prefers it; if its slot is full and the pick wants
    // another kind, the store-first below clears the hands (R7 anti-wedge).
    const carried = this.dwarf.carriedItem;
    if (carried !== null && !this.recipeInputs.some(entry => entry.item === carried)) {
      this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
      this.completed = false;
      return;
    }

    const outputRoomForNextYield = service.CanAccept(this.building, outputItem, this.recipe.outputPerInput);
    const outputStock = service.Count(this.building, outputItem);
    const firstEntry = this.recipeInputs[0];
    const inputStock = service.Count(this.building, firstEntry.item);
    const inputRoom = service.CanAccept(this.building, firstEntry.item, DWARF_CARRY_LIMIT);

    // CAV-032: a depleted mine's only work is the haul-out closure - drain
    // the produced ore and the leftover fuel Logs into a storage house.
    const depleted = (this.building as Mine).depleted === true;

    // Phase 1 — haul: output that cannot fit the next yield must move, and
    // depleted mines must drain all produced goods because they cannot
    // produce again.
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
      this.subGoals.Push(new WithdrawGoodsGoal(this.dwarf, this.building, firstEntry.item, DWARF_CARRY_LIMIT, doorCell));
      this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, doorCell)));
      this.completed = false;
      return;
    }

    // Phase 2 — fetch (CAV-031, architecture D5): one input kind per trip.
    // CAV-032: never fetch for a depleted mine - refilling a closed mine
    // would strand the goods in a building that cannot use them.
    const fetchEntry = this.FindFetchEntry(service);
    if (!depleted && fetchEntry) {
      if (this.dwarf.carriedItem !== null && this.dwarf.carriedItem !== fetchEntry.item) {
        // The pick wants a kind the hands do not hold (the carried input
        // kind's slot is full): store the carried goods first — the next
        // decision fetches with free hands. Without this the collect leg's
        // Withdraw refuses (wrong kind in hand) and the cycle wedges.
        this.subGoals.Push(new StoreCarriedGoodsGoal(this.dwarf));
        this.completed = false;
        return;
      }

      const tripQty = Math.min(DWARF_CARRY_LIMIT, service.CanAccept(this.building, fetchEntry.item, DWARF_CARRY_LIMIT));
      // LIFO: the deposit-at-door leg runs last, the collect trip first.
      this.subGoals.Push(new DepositGoodsGoal(this.dwarf, this.building, fetchEntry.item, doorCell));
      this.subGoals.Push(new CollectGoodsGoal(this.dwarf, fetchEntry.item, tripQty, doorCell));
      this.completed = false;
      return;
    }

    // Phase 3 — process: every input entry holds its per-cycle quantity
    // (3 Iron + 2 Coal for the Steelworks), the output can take the next
    // yield, and (CAV-030) the production latch is engaged - parking inside
    // a below-threshold mine that never produces while fetchable logs sit
    // elsewhere is the stuck-worker bug the latch check removes; the fetch
    // phase above builds the input toward the threshold instead. Park at
    // the door cell; the building's Tick does the timed work while the
    // dwarf is inside. The hold ends at the next boundary (or when the
    // conditions flip).
    if (this.AllInputsAtQuantity(service) && outputRoomForNextYield >= this.recipe.outputPerInput && this.IsProductionEngaged()) {
      this.subGoals.Push(new FollowPathGoal(this.dwarf, MapService.Instance.paths.ShortestUnweightedPath(from, doorCell)));
      this.completed = false;
      return;
    }

    // Phase 4 — bounded wait: no fetchable input anywhere (and nothing to
    // haul). Hold a bounded repoll window, then complete so WhatsNext
    // re-decides.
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
    // (output filled up, inputs consumed by the building's Tick). The hold
    // shape: once the walk drained and the dwarf stands at the door with
    // processing preconditions holding, stay put until they break or the
    // per-cycle clock completes a cycle.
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
      // CAV-031 (architecture D5): processability requires EVERY input
      // entry at its per-cycle quantity.
      const stillProcessable = this.AllInputsAtQuantity(service) &&
        service.CanAccept(this.building, this.recipe.outputItem, this.recipe.outputPerInput) >= this.recipe.outputPerInput &&
        this.IsProductionEngaged();
      if (!this.IsInsideFootprint() || !stillProcessable) {
        // Conditions flipped (a cycle processed out, output filled, dwarf
        // pushed off the footprint): hand control back to WhatsNext.
        this.completed = true;
      } else if (this.InputStocksChanged(service)) {
        // A cycle boundary just crossed (the building consumed from the
        // input entries): report completion so WhatsNext re-decides.
        this.RefreshInputStocks(service);
        this.completed = true;
      } else {
        this.completed = false;
      }
    }

    return returnValue;
  }

  // CAV-031 (architecture D5): the hold's boundary tracking generalizes the
  // single `lastInputStock` to per-entry stocks — a count change in ANY
  // kind (the dual-input boundary consumes Iron and Coal in the same tick)
  // completes the hold. Plain array sized once at the hold engage; the
  // per-frame scans allocate nothing.
  private lastInputStocks: number[] = [];

  private RefreshInputStocks(service: InventoryService): void {
    for (let i = 0; i < this.recipeInputs.length; i++) {
      this.lastInputStocks[i] = service.Count(this.building, this.recipeInputs[i].item);
    }
  }

  private InputStocksChanged(service: InventoryService): boolean {
    for (let i = 0; i < this.recipeInputs.length; i++) {
      if (service.Count(this.building, this.recipeInputs[i].item) !== this.lastInputStocks[i]) {
        return true;
      }
    }
    return false;
  }

  // True when the walk drained with the dwarf at the door cell and the
  // processing preconditions hold — the hold phase of the process cycle.
  private ShouldHoldAtDoor(): boolean {
    // CAV-034 (architecture D4): a building that went OFF refuses any NEW
    // park (the guard runs before the stock checks) — a hold that BEGAN
    // before the toggle still finishes its step, because the hold
    // continuation check in Run is deliberately left flag-free.
    if (!(this.building.isOperational ?? true)) {
      return false;
    }
    const service = InventoryService.Instance;
    const atDoor = this.dwarf.position.x === this.DoorCell().x &&
      this.dwarf.position.y === this.DoorCell().y;
    if (!atDoor) {
      return false;
    }

    const outputRoom = service.CanAccept(this.building, this.recipe.outputItem, this.recipe.outputPerInput);
    if (this.AllInputsAtQuantity(service) && outputRoom >= this.recipe.outputPerInput && this.IsProductionEngaged()) {
      this.RefreshInputStocks(service);
      return true;
    }
    return false;
  }
}
