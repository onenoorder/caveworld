// CAV-022 (architecture D4): provisional item id taxonomy for the building
// inventory system, beside BuildingIds (same convention, same folder).
// Members: Planks, Stone, Steel, Tool, Cogwheel, Food, Charcoal, Water,
// Crystal, Bamboo. CAV-023 appends Bamboo as the 10th member (numeric append —
// nothing existing shifts, keeping the ids stable for phase-2 serialization).
// CAV-027 (architecture D1): Wood renames to Planks — a member-name-only
// change (numeric id 0 stable, so phase-2 serialization ids stay unchanged) —
// and Log is appended as the 11th member (id 10): the production input trees
// yield through the existing harvest pipeline and the Woodworks consumes.
// CAV-028 (architecture D3): Brick is appended as the 12th member (id 11,
// after Log — the as-built append-only convention; the story's "after Bamboo"
// wording predates CAV-027's Log append): the Stoneworks production output.
// CAV-030 (architecture D4): Coal and Iron append at the tail. The invariant
// is append-only - no existing member shifts, phase-2 serialization ids stay
// stable - and Coal is a new member distinct from Charcoal (id 6). Absolute
// ids are pinned nowhere: tests assert the tail property, so a parallel
// append (e.g. CAV-028's Brick) stacks cleanly at merge.
// CAV-039: Mithril appends at the tail (id 14) - the Mithrilmine's recipe
// output, same append-only invariant, same tail-property test guard.
// Extending this enum later is a data change, not a logic change.
export enum ItemIds {
  Planks,
  Stone,
  Steel,
  Tool,
  Cogwheel,
  Food,
  Charcoal,
  Water,
  Crystal,
  Bamboo,
  Log,
  Brick,
  Coal,
  Iron,
  Mithril
}
