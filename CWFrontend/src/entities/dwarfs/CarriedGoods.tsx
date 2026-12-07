import { ItemIds } from '_utilities/Enums';
import { AddResult, RemoveResult } from '_buildings/inventory/IInventory';

// CAV-019 (architecture D1/D3/D7): the per-dwarf carried-goods contract.
// Plain data — one item kind at a time, up to DWARF_CARRY_LIMIT individual
// items — exactly the CAV-020 Q2 resolution: carried goods are exempt from
// slot/stack semantics, so this never touches Slot/IInventory shapes beyond
// the shared result vocabulary. Serializable as-is (phase-2 persistence
// keeps { carriedItem, carriedCount }).
//
// Invariants (I1/I2/I3):
//   I1: carriedCount === 0 ⇔ carriedItem === null
//   I2: 0 <= carriedCount <= DWARF_CARRY_LIMIT
//   I3: the kind can only change while carriedCount === 0
//
// The InventoryService is the ONLY writer; the public fields are the read
// surface (CAV-021's panel reads them directly — no view API).
export interface CarriedGoods {
  carriedItem: ItemIds | null;
  carriedCount: number;
}

// CAV-020 Q2 (resolved): one kind, up to 6 individual items, no 64-cap.
export const DWARF_CARRY_LIMIT = 6;

// Pure rule (architecture D3): grant items to a dwarf. Mutates the goods
// object in place and reports accepted vs rejected — never throws. A second
// kind while carrying is rejected whole; overflow past the limit is rejected
// as a remainder; qty <= 0 is a no-op.
export function GiveCarried(goods: CarriedGoods, item: ItemIds, qty: number): AddResult {
  if (qty <= 0) {
    return { accepted: 0, rejected: 0 };
  }

  // I3: the kind can only change at count 0 (I1: null ⇔ 0).
  if (goods.carriedItem !== null && goods.carriedItem !== item) {
    return { accepted: 0, rejected: qty };
  }

  const room = DWARF_CARRY_LIMIT - goods.carriedCount;
  const accepted = Math.min(room, qty);
  goods.carriedItem = item;
  goods.carriedCount += accepted;
  return { accepted, rejected: qty - accepted };
}

// Pure rule (architecture D3): release items from a dwarf. Mutates the goods
// object in place and reports removed vs missing — never throws. Clamped to
// what is actually carried of that kind; the count reaching 0 clears the kind
// (I1).
export function TakeCarried(goods: CarriedGoods, item: ItemIds, qty: number): RemoveResult {
  if (qty <= 0 || goods.carriedItem !== item || goods.carriedCount <= 0) {
    return { removed: 0, missing: qty };
  }

  const removed = Math.min(goods.carriedCount, qty);
  goods.carriedCount -= removed;
  if (goods.carriedCount === 0) {
    goods.carriedItem = null;
  }
  return { removed, missing: qty - removed };
}