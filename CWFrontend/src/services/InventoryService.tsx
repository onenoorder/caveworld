import { IBuilding, GetSlotStatus, SlotView, GetStartingGoods, ValidateStartingGoods } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';
import { EntityService } from '_services/index';
import { IDwarf } from '_dwarfs/index';
import { AddResult, RemoveResult, TransferResult, IInventory } from '_buildings/inventory/IInventory';
import { GiveCarried, TakeCarried, DWARF_CARRY_LIMIT } from '_dwarfs/CarriedGoods';

// CAV-022 (architecture D1/D5/D7/D9): inventory controller. Repurposed from
// the dead JobService duplicate (zero callers, verified) — the stale job-queue
// code is deleted. Stateless: every Building owns its inventory; the service
// is the single API surface through which goods move and are read, enforcing
// the built-state gate (state === 4, the GetLimit() precedent — NOT IsBuild(),
// which would permanently lock out MainHouse, born state 4 with buildProgress
// 0). JobService keeps the job queue untouched (Core Architecture decision).
class InventoryService {
  public static Instance: InventoryService;

  private constructor() {
  }

  public static Setup() {
    if (InventoryService.Instance)
      InventoryService.Instance.Destroy();

    InventoryService.Instance = new InventoryService();
  }

  // Adds while state === 4; an unbuilt building exists but accepts nothing.
  Add(building: IBuilding, item: ItemIds, qty: number): { accepted: number; rejected: number } {
    if (building.state < 4) {
      return { accepted: 0, rejected: qty };
    }

    return building.inventory.Add(item, qty);
  }

  // No gate on remove — an unbuilt building never accepted anything, so its
  // stock is empty; removal simply reports everything as missing.
  Remove(building: IBuilding, item: ItemIds, qty: number): { removed: number; missing: number } {
    return building.inventory.Remove(item, qty);
  }

  // Capacity-first: moves min(sourceAvailable, targetCapacity, qty) — remove
  // and add in one step, no rollback path needed. Clamping to the source's
  // availability is what prevents item duplication.
  Transfer(from: IBuilding, to: IBuilding, item: ItemIds, qty: number): { moved: number } {
    const capacity = this.CanAccept(to, item, qty);
    const sourceAvailable = this.Count(from, item);
    const moved = Math.min(qty, capacity, sourceAvailable);
    this.Remove(from, item, moved);
    this.Add(to, item, moved);
    return { moved };
  }

    // Total count of an item currently held by a building (read API).
  Count(building: IBuilding, item: ItemIds): number {
    let total = 0;
    for (const slot of building.inventory.GetSlots()) {
      if (slot.itemType === item) {
        total += slot.count;
      }
    }
    return total;
  }

  // CAV-017 (architecture D2): the world aggregate read behind the placement
  // prerequisite gate — Σ Count(b, item) over the entity registry filtered to
  // built buildings (state === 4, never IsBuild()). The built-state filter is
  // a stock-read policy this service already owns (Add/CanAccept/
  // ApplyStartingGoods), so the world aggregate belongs here rather than
  // being reimplemented at the UI hook and the gate. Aggregates over ALL
  // built building kinds (not storages only), which is what includes the
  // MainHouse boot stock (CAV-024) and lets the gate open at boot. Always
  // live, never cached — stock legitimately moves in both directions
  // (transfers in, CAV-023 consumption out) and the gate re-reads on every
  // evaluation. Read-only: no write API is reachable from here (AC-5 holds
  // by construction). EntityService resolves through Instance at call time —
  // the tolerated runtime-only cross-service read (acyclic: EntityService
  // never reaches back into this service). Callers guarantee the boot order
  // (the menu hook and TryBuild both run only once the services exist), so
  // there is no pre-boot branch here — the same discipline as Count.
  CountWorldStock(item: ItemIds): number {
    let total = 0;
    for (const building of EntityService.Instance.buildings) {
      if (building.state === 4) {
        total += this.Count(building, item);
      }
    }
    return total;
  }

  // Free capacity for the item (CAV-023 planning query); 0 while unbuilt.
  CanAccept(building: IBuilding, item: ItemIds, qty: number): number {
    if (building.state < 4) {
      return 0;
    }

    return building.inventory.CanAccept(item, qty);
  }

  // Read API for the selection panel (CAV-021) — always works, built or not.
  GetBuildingStock(building: IBuilding): SlotView[] {
    // CAV-020 (architecture S1): the slot snapshot mapped through
    // GetSlotStatus so the panel gets { itemType, count, status } in one call
    // and never derives stacking rules itself. Views are fresh objects per
    // call (snapshot semantics preserved); the stored Slot[] stays
    // serializable and is never handed out directly.
    return building.inventory.GetSlots().map(slot => {
      const view: SlotView = {
        itemType: slot.itemType,
        count: slot.count,
        status: GetSlotStatus(slot),
      };
      return view;
    });
  }

  // CAV-024 (architecture D3): world-boot pre-load of a building's configured
  // starting goods — the single write surface, so the state gate stays the one
  // policy point. Unconfigured types are a no-op (AC-6). Invalid config throws
  // (a developer-time error on static data, never runtime input — AC-4) and the
  // validation runs before any Add, so nothing is applied on failure: no silent
  // truncation, no partial application. If the gated Add still reports a
  // remainder (a configured-but-unbuilt type — future misuse), the tripwire
  // throws loudly instead of silently stocking an unbuilt building.
  ApplyStartingGoods(building: IBuilding): void {
    const entries = GetStartingGoods(building.name);
    if (entries.length === 0) {
      return;
    }

    const error = ValidateStartingGoods(entries, building.inventory.slotCount);
    if (error) {
      throw new Error(`StartingGoods config invalid for ${building.name}: ${error}`);
    }

    for (const entry of entries) {
      const result = this.Add(building, entry.itemType, entry.count);
      if (result.rejected > 0) {
        throw new Error(`StartingGoods for ${building.name}: Add rejected ${result.rejected} of ${entry.count} ${ItemIds[entry.itemType]} — check the built-state gate and slot capacity`);
      }
    }
  }

  // CAV-019 (architecture D2/D3): grants items to a dwarf. Pure rules in
  // GiveCarried reject a second kind and overflow past DWARF_CARRY_LIMIT —
  // accepted vs rejected is reported, nothing ever throws.
  Give(dwarf: IDwarf, item: ItemIds, qty: number): AddResult {
    return GiveCarried(dwarf, item, qty);
  }

  // CAV-019 (architecture D2/D3): releases items from a dwarf — clamped to
  // what is carried; the shortage is reported as missing, never thrown.
  Take(dwarf: IDwarf, item: ItemIds, qty: number): RemoveResult {
    return TakeCarried(dwarf, item, qty);
  }

  // CAV-019 (architecture D5): dwarf → building. Clamp-to-carried FIRST (the
  // duplication guard: the building can never receive more than the dwarf
  // releases), then Add through the built-state gate and slot/64 rules — the
  // existing seam, never duplicated here — then take back exactly what the
  // building accepted (no loss on a partial move).
  Deposit(dwarf: IDwarf, building: IBuilding, qty: number): TransferResult {
    if (dwarf.carriedItem === null || qty <= 0) {
      return { moved: 0 };
    }

    const requested = Math.min(qty, dwarf.carriedCount);
    const result = this.Add(building, dwarf.carriedItem, requested);
    const moved = result.accepted;
    this.Take(dwarf, dwarf.carriedItem, moved);
    return { moved };
  }

  // CAV-019 (architecture D6): building → dwarf. The kind rule first (a
  // different kind while carrying moves nothing), then the capacity clamp
  // min(DWARF_CARRY_LIMIT − carriedCount, qty) — over-withdrawal is clamped
  // and reported, never throws — then Remove from the building and give the
  // dwarf exactly what the building provided.
  Withdraw(dwarf: IDwarf, building: IBuilding, item: ItemIds, qty: number): TransferResult {
    if (dwarf.carriedItem !== null && dwarf.carriedItem !== item) {
      return { moved: 0 };
    }

    const capacity = DWARF_CARRY_LIMIT - dwarf.carriedCount;
    const requested = Math.min(qty, capacity);
    if (requested <= 0) {
      return { moved: 0 };
    }

    const result = this.Remove(building, item, requested);
    const moved = result.removed;
    this.Give(dwarf, item, moved);
    return { moved };
  }

    // CAV-023 (architecture D5): dwarf → plain-inventory site delivery — the
  // reserved "staging" op behind the job-owned construction staging. The exact
  // Deposit composition minus the built-state gate: the target is an IInventory
  // (a job-owned staging Inventory, not an IBuilding), and a site *must*
  // accept goods while under construction. The CAV-022 gate on Add/Deposit is
  // NOT widened — buildings still accept only at state === 4.
  // Clamp-to-carried FIRST (the duplication guard: staging can never receive
  // more than the dwarf releases), then the domain slot/64 rules via
  // inventory.Add, then take back exactly what landed (no loss on a partial
  // accept — the remainder stays carried).
  DepositToInventory(dwarf: IDwarf, inventory: IInventory, qty: number): TransferResult {
    if (dwarf.carriedItem === null || qty <= 0) {
      return { moved: 0 };
    }

    const requested = Math.min(qty, dwarf.carriedCount);
    const result = inventory.Add(dwarf.carriedItem, requested);
    const moved = result.accepted;
    this.Take(dwarf, dwarf.carriedItem, moved);
    return { moved };
  }

  Destroy() {
  }
}

export { InventoryService };
