export type { IDwarf } from './IDwarf';
export { Dwarf } from './Dwarf';
export { RedDwarf } from './RedDwarf';
export { BlueDwarf } from './BlueDwarf';
export { GreenDwarf } from './GreenDwarf';
// CAV-019 (architecture D1/D3): the carried-goods contract and pure rules are
// public API — InventoryService and future CAV-023 hauling jobs program
// against them. CarriedBadge is render-internal: NOT exported here (it stays
// unbarreled, imported relatively by Dwarf.tsx only).
export type { CarriedGoods } from './CarriedGoods';
export { DWARF_CARRY_LIMIT, GiveCarried, TakeCarried } from './CarriedGoods';
// CAV-026 (architecture D2): the fatigue cadence constants are public API —
// SleepGoal, the unit suites and the e2e spec import them.
export { SLEEP_INTERVAL, SLEEP_DURATION } from './Dwarf';