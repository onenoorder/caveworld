// CAV-022 (architecture D4): provisional item id taxonomy for the building
// inventory system, beside BuildingIds (same convention, same folder).
// Members: Wood, Stone, Steel, Tool, Cogwheel, Food, Charcoal, Water, Crystal,
// Bamboo. CAV-023 appends Bamboo as the 10th member (numeric append — nothing
// existing shifts, keeping the ids stable for phase-2 serialization).
// Extending this enum later is a data change, not a logic change.
export enum ItemIds {
  Wood,
  Stone,
  Steel,
  Tool,
  Cogwheel,
  Food,
  Charcoal,
  Water,
  Crystal,
  Bamboo
}
