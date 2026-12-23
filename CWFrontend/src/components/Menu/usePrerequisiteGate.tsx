import { useEffect, useState } from 'react';
import { BuildingIds, ItemIds } from '_utilities/Enums';
import { BuildingFactory } from '_factories/index';
import { Vector3 } from 'three';
import { InventoryService, EntityService } from '_services/index';
import { GoodsRequirement, GetBuildingGoodsRequirements } from '_buildings/inventory/ConstructionGoodsConfig';
import { EvaluatePrerequisites, PrerequisiteEvaluation } from '_buildings/prerequisites/EvaluatePrerequisites';

// CAV-017 (architecture D4): the React↔sim bridge for the bottom building
// strip — the useSelection precedent (functional child + hook + setInterval
// poll, mounted only once booted) mirrored for the gate. GameComponent is a
// class component that does not re-render per simulation state; this hook is
// the re-render source that keeps the disabled/tooltip state live (AC-3/AC-4).
//
// Two memos, two lifetimes:
//   1. Per-type requirements (session-static): resolved once per type through
//      throwaway BuildingFactory.Build(id, new Vector3()) instances read for
//      name/width/height, then discarded — never registered, never added to
//      the scene. Requirements are static per type; only stock is live.
//   2. Per-poll stock: CountWorldStock computed once per DISTINCT item across
//      all icons, then rows evaluate against the memo — caps the per-tick
//      cost at ≤ ~10 aggregate scans instead of icon × requirement × building
//      recomputation.
//
// Deviation from useSelection (recorded by the UX design): the poll is
// unconditional — stock has no event seam (CAV-019 transfers, CAV-023
// consumption move it outside any React-visible event), so there is no
// start/stop dance. Read-only: the hook never writes to services.

export const BUILDING_GATE_POLL_MS = 100;

// The 20 bottom-strip icons in GameComponent's left→right order (the render
// contract manifest; markup moves verbatim into BuildingMenu). Exported for
// BuildingMenu (order/widths drive the strip and the popover anchor offsets).
export const GATE_MANIFEST: Array<{ id: BuildingIds; alt: string; width: number; src: string; title?: string }> = [
  { id: BuildingIds.TinyHouse, alt: 'TinyHouse', width: 40, src: 'textures/buildings/houses/TinyHouse/TinyHouse.png' },
  { id: BuildingIds.SmallHouse, alt: 'SmallHouse', width: 40, src: 'textures/buildings/houses/SmallHouse/SmallHouse.png' },
  { id: BuildingIds.MediumHouse, alt: 'MediumHouse', width: 40, src: 'textures/buildings/houses/MediumHouse/MediumHouse.png' },
  { id: BuildingIds.BigHouse, alt: 'BigHouse', width: 60, src: 'textures/buildings/houses/BigHouse/BigHouse.png' },
  { id: BuildingIds.HugeHouse, alt: 'HugeHouse', width: 60, src: 'textures/buildings/houses/HugeHouse/HugeHouse.png' },
  { id: BuildingIds.SmallStorageHouse, alt: 'SmallStorageHouse', width: 40, src: 'textures/buildings/storages/SmallStorageHouse/SmallStorageHouse.png' },
  { id: BuildingIds.MediumStorageHouse, alt: 'MediumStorageHouse', width: 60, src: 'textures/buildings/storages/MediumStorageHouse/MediumStorageHouse.png' },
  { id: BuildingIds.BigStorageHouse, alt: 'BigStorageHouse', width: 60, src: 'textures/buildings/storages/BigStorageHouse/BigStorageHouse.png' },
  { id: BuildingIds.Woodworks, alt: 'Woodworks', width: 60, src: 'textures/buildings/factories/Woodworks/Woodworks.png' },
  { id: BuildingIds.Stoneworks, alt: 'Stoneworks', width: 60, src: 'textures/buildings/factories/Stoneworks/Stoneworks.png' },
  { id: BuildingIds.Steelworks, alt: 'Steelworks', width: 60, src: 'textures/buildings/factories/Steelworks/Steelworks.png' },
  { id: BuildingIds.Waterworks, alt: 'Waterworks', width: 60, src: 'textures/buildings/factories/Waterworks/Waterworks.png' },
  { id: BuildingIds.ToolFactory, alt: 'ToolFactory', width: 60, src: 'textures/buildings/factories/ToolFactory/ToolFactory.png' },
  { id: BuildingIds.CogwheelFactory, alt: 'CogwheelFactory', width: 60, src: 'textures/buildings/factories/CogwheelFactory/CogwheelFactory.png' },
  { id: BuildingIds.FoodFactory, alt: 'FoodFactory', width: 60, src: 'textures/buildings/factories/FoodFactory/FoodFactory.png' },
  { id: BuildingIds.CharcoalBurner, alt: 'CharcoalBurner', width: 60, src: 'textures/buildings/factories/CharcoalBurner/CharcoalBurner.png' },
  { id: BuildingIds.Laboratory, alt: 'Laboratory', width: 60, src: 'textures/buildings/factories/Laboratory/Laboratory.png' },
  { id: BuildingIds.CrystalLoadingstation, alt: 'CrystalLoadingstation', width: 60, src: 'textures/buildings/factories/CrystalLoadingstation/CrystalLoadingstation.png' },
  { id: BuildingIds.Bamboo, alt: 'Bamboo', width: 40, src: 'textures/plants/bamboo/Bamboo.png', title: 'Plant Bamboo' },
  { id: BuildingIds.Tree, alt: 'Tree', width: 40, src: 'textures/plants/tree/Tree.png', title: 'Plant Tree' },
];

// The gate states BuildingMenu renders. 'free' = zero requirements (plants) —
// today's exact behavior, never disabled, native title only.
export type GateState = 'met' | 'unmet' | 'free';

export interface GatedIcon {
  id: BuildingIds;
  alt: string;
  width: number;
  src: string;
  title?: string;
  state: GateState;
  evaluation: PrerequisiteEvaluation;
}

// Session-static: per-type requirements memoized once (module-level, D4).
// Throwaway factory instances resolve name/width/height — the same shape
// TryBuild will read at click time. Fail-safe: an instance whose name is not
// in the tier table (plants, mines) resolves to [] (never gates).
const REQUIREMENTS_BY_TYPE: Map<BuildingIds, GoodsRequirement[]> = (() => {
  const map = new Map<BuildingIds, GoodsRequirement[]>();
  for (const entry of GATE_MANIFEST) {
    const throwaway = BuildingFactory.Build(entry.id, new Vector3(0, 0, 0));
    map.set(entry.id, GetBuildingGoodsRequirements(throwaway.name, throwaway.width, throwaway.height));
  }
  return map;
})();

function evaluateGate(): GatedIcon[] {
  // One aggregate scan per DISTINCT item per poll (not per row).
  const stock = new Map<ItemIds, number>();
  const stockOf = (item: ItemIds): number => {
    let have = stock.get(item);
    if (have === undefined) {
      have = InventoryService.Instance.CountWorldStock(item);
      stock.set(item, have);
    }
    return have;
  };

  return GATE_MANIFEST.map(entry => {
    const requirements = REQUIREMENTS_BY_TYPE.get(entry.id) as GoodsRequirement[];
    const evaluation = EvaluatePrerequisites(requirements, stockOf);
    const state: GateState = requirements.length === 0 ? 'free' : (evaluation.met ? 'met' : 'unmet');
    return { id: entry.id, alt: entry.alt, width: entry.width, src: entry.src, title: entry.title, state, evaluation };
  });
}

export interface PrerequisiteGateState {
  icons: GatedIcon[];
}

export function usePrerequisiteGate(): PrerequisiteGateState {
  // Pre-boot defensiveness (the useSelection precedent): Instance is absent
  // only before World boot — GameComponent mounts BuildingMenu only once
  // booted, so this is a test/pre-boot defensive read. Zeroed state, no throw.
  const servicesReady = !!(InventoryService.Instance && EntityService.Instance);
  const [state, setState] = useState<PrerequisiteGateState>(() => servicesReady ? { icons: evaluateGate() } : { icons: [] });

  useEffect(() => {
    if (!InventoryService.Instance || !EntityService.Instance) {
      return;
    }

    const poll = setInterval(() => {
      setState({ icons: evaluateGate() });
    }, BUILDING_GATE_POLL_MS);

    return () => {
      clearInterval(poll);
    };
  }, []);

  return state;
}
