import { ItemIds } from '_utilities/Enums';
import { GoodsRequirement } from '_buildings/inventory/ConstructionGoodsConfig';

// CAV-017 (architecture D2): pure prerequisite evaluation. No service imports,
// no `three`, no state — the caller supplies a stock-lookup closure, so the
// menu poll and the TryBuild backstop compose the same comparator over
// different read paths. Rows carry EVERY requirement (not only the unmet
// subset): AC-1's tooltip tints met rows moss-green and unmet rows rust-red,
// so the view needs the full set. Exact-boundary semantics: have >= count
// counts as met (stock == requirement passes — the CAV-023 AreGoodsStaged
// comparator). Empty requirements (plants, mines, MainHouse, unknown names —
// the ConstructionGoodsConfig fail-safe) evaluate vacuously met.

export interface RequirementRow {
  itemType: ItemIds;
  count: number;
  have: number;
  met: boolean;
}

export interface PrerequisiteEvaluation {
  met: boolean;
  rows: RequirementRow[];
}

export function EvaluatePrerequisites(
  requirements: GoodsRequirement[],
  available: (item: ItemIds) => number,
): PrerequisiteEvaluation {
  const rows: RequirementRow[] = requirements.map(requirement => {
    const have = available(requirement.itemType);
    return {
      itemType: requirement.itemType,
      count: requirement.count,
      have,
      met: have >= requirement.count,
    };
  });

  const met = rows.every(row => row.met);
  return { met, rows };
}
