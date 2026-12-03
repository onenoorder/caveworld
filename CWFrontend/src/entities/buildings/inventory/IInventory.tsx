import { ItemIds } from '_utilities/Enums';

// CAV-022 (architecture D3): slot model for building inventories.
// One item type per slot; a null itemType with count 0 is an empty slot;
// STACK_SIZE_LIMIT is fixed at 64 per the CAV-020 / epic-brief framing.

export interface Slot {
  itemType: ItemIds | null;
  count: number;
}

export interface AddResult {
  accepted: number;
  rejected: number;
}

export interface RemoveResult {
  removed: number;
  missing: number;
}

export interface TransferResult {
  moved: number;
}

export const STACK_SIZE_LIMIT = 64;

// CAV-020 (architecture S1): per-slot status is derived at the read boundary
// from (itemType, count) — never stored on Slot, so it cannot drift from the
// count. String values keep the projection render-friendly for CAV-021.
export enum SlotStatus {
  Empty = 'empty',
  Partial = 'partial',
  Full = 'full',
}

// CAV-020 (architecture S1): read-time projection for the selection panel
// (CAV-021). Never serialized — phase-2 persistence keeps the plain Slot[].
export interface SlotView {
  itemType: ItemIds | null;
  count: number;
  status: SlotStatus;
}

// CAV-020 (architecture S1): pure derivation — count drives. null/0 is an
// empty slot, count >= STACK_SIZE_LIMIT is full, 1..63 partial. Illegal
// states fail safe ({Stone,0} → Empty, {Stone,65} → Full), never an exception.
export function GetSlotStatus(slot: Slot): SlotStatus {
  if (slot.itemType === null || slot.count <= 0) {
    return SlotStatus.Empty;
  }
  if (slot.count >= STACK_SIZE_LIMIT) {
    return SlotStatus.Full;
  }
  return SlotStatus.Partial;
}

export interface IInventory {
  readonly slotCount: number;

  // Snapshot copy — callers cannot mutate internal state through it.
  GetSlots(): Slot[];

  // Free capacity for the item across partial + empty slots.
  CanAccept(item: ItemIds, qty: number): number;

  Add(item: ItemIds, qty: number): AddResult;
  Remove(item: ItemIds, qty: number): RemoveResult;
}
