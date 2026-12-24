export type { IBuilding } from './IBuilding';
export type { IPlant } from './IPlant';
export { Building } from './Building';
export { Plant, GROWTH_FRAME_SECONDS, SEED_ROLL_SECONDS } from './Plant';
export type { SeedCellSource } from './Plant';
export { Bamboo } from './Bamboo';
export { BambooField } from './BambooField';
export { Tree } from './Tree';
export { TreeForest } from './TreeForest';
export * from './mines';
// CAV-022: inventory domain module — re-exported for external consumers
// (InventoryService, tests). Building.tsx imports it relatively, never through
// this barrel (architecture import-direction rules).
export * from './inventory/IInventory';
export * from './inventory/Inventory';
export * from './inventory/BuildingInventoryConfig';
// CAV-024: starting-goods config module — same barrel convention as the
// inventory domain above.
export * from './inventory/StartingGoods';
// CAV-027: production-recipe config module (the ConstructionGoodsConfig
// pattern) — the recipe, constants, and slot-kind projection.
export * from './inventory/ProductionRecipes';
export * from './houses';
export * from './storages';
export * from './factories';