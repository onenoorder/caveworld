import { IBuilding } from '_buildings/index';
import { IDwarf } from '_dwarfs/index';
import { SlotView } from '_buildings/inventory/IInventory';
import { ItemIds, DwarfKind } from '_utilities/Enums';
import { EntityService, InventoryService } from '_services/index';
import { IConstruction } from '_constructions/index';

// CAV-021 (architecture D5/D6): pure view-model mapping for the selection
// panel. Data-in/data-out — no React, no Three.js, no state. Every value is
// read through the existing service seams (GetBuildingStock, the CAV-019
// carried fields, EntityService.dwarfs) and never re-derived here: slot status
// already arrives projected from the seam (CAV-020 S1), stacking rules stay
// upstream, and the panel components render exactly this shape.

export interface BuildingPanelView {
  name: string;
  state: number;
  // CAV-043: the building's own completion answer (IsFullyBuilt) — the
  // projection ASKS the family, it never re-derives "built" from a raw
  // state number (mines complete at state 6, not the base state 4).
  isBuilt: boolean;
  slots: SlotView[];
  isHouse?: boolean;
  residents?: string[];
  residentLabels?: string[];
  // CAV-034 (architecture D5): the On/Off projection. canToggle is the
  // FAMILY check (isMine || isFactory — never a recipe lookup, so the
  // inert Gold/Crystal/Mithril mines keep their control); isOperational
  // reads the live flag with the ?? true default for flag-less doubles.
  canToggle?: boolean;
  isOperational?: boolean;
}

export interface DwarfPanelView {
  kind: DwarfKind;
  kindLabel: string;
  // Position in EntityService.dwarfs — the header renders `${kindLabel} #${index + 1}`
  // (UX design; the registry is stable today, no dwarf removal exists).
  index: number;
    hasCarriedContract: boolean;
  carriedItem: ItemIds | null;
  carriedCount: number;
  homeName?: string | null;
  // CAV-033: the dwarf's current goal and job. goalLabel includes the active
  // composite-goal path after the life-cycle root; job is null when the dwarf
  // holds no job — the mapper
  // projects the explicit 'Idle' / 'None' fallbacks and the component
  // renders them as plain states, never invented entities.
  goalLabel: string;
  jobLabel: string;
}

export type DwarfJobTarget = IBuilding | IConstruction;

const KIND_LABELS: Record<DwarfKind, string> = {
  [DwarfKind.RED]: 'Red Dwarf',
  [DwarfKind.GREEN]: 'Green Dwarf',
  [DwarfKind.BLUE]: 'Blue Dwarf',
};

export function GetBuildingPanelView(building: IBuilding): BuildingPanelView {
  const isHouse = 'residence' in building;
  const residents = isHouse
    ? (building as IBuilding & { residence: IDwarf[] }).residence.map(dwarf => {
        const index = EntityService.Instance.dwarfs.indexOf(dwarf);
        return `${KIND_LABELS[dwarf.kind]}${index >= 0 ? ` #${index + 1}` : ''}`;
      })
    : [];

    return {
    name: building.name,
    state: building.state,
    // CAV-043: ASK the building instead of guessing from the state number.
    // The panel layer holds no family branching; a family with a different
    // completion state overrides IsFullyBuilt and this projection (and the
    // panel) never change.
    isBuilt: building.IsFullyBuilt(),
    slots: InventoryService.Instance.GetBuildingStock(building),
    isHouse,
    residents,
    residentLabels: residents,
    // CAV-034 (architecture D5): the toggle projection — family-based
    // visibility, live operational state. The panel components render
    // exactly this shape; the write path goes through SetBuildingOperational
    // below (the ONE write seam).
    canToggle: building.isMine === true || building.isFactory === true,
    isOperational: building.isOperational ?? true,
  };
}

// CAV-034 (architecture D5): the single write seam for the panel layer —
// the deliberate, one-extension of CAV-021's display-only panel contract.
// Pure data-in/data-out: no React, no service imports, the service layer
// stays React-free and the panel components stay render-thin. Safe no-op
// on flag-less IBuilding doubles (the defensive `?.` read-shape mirrored
// on the write side).
export function SetBuildingOperational(building: IBuilding, on: boolean): void {
  building.SetOperational?.(on);
}

export function GetDwarfPanelView(dwarf: IDwarf): DwarfPanelView {
  // D6: read the CAV-019 carried-goods contract defensively — when the fields
  // are absent the view reports the empty-handed data shape (the component
  // renders the explicit Empty-handed state); when they are present the guard
  // passes and this module needs zero changes. No parallel fields, no defaults.
  const hasCarriedContract = 'carriedItem' in dwarf && 'carriedCount' in dwarf;

  return {
    kind: dwarf.kind,
    kindLabel: KIND_LABELS[dwarf.kind],
    index: EntityService.Instance.dwarfs.indexOf(dwarf),
    hasCarriedContract,
        carriedItem: hasCarriedContract ? dwarf.carriedItem : null,
    carriedCount: hasCarriedContract ? dwarf.carriedCount : 0,
    homeName: dwarf.home?.name ?? null,
    // CAV-033: prefer the composite path when available; simple goal doubles
    // and non-composite goals retain the existing GetName() behavior.
    goalLabel: dwarf.goal && 'GetGoalPath' in dwarf.goal && typeof dwarf.goal.GetGoalPath === 'function'
      ? dwarf.goal.GetGoalPath()
      : dwarf.goal?.GetName() ?? 'Idle',
    jobLabel: dwarf.job?.name ?? 'None',
  };
}

export function GetDwarfJobTarget(dwarf: IDwarf): DwarfJobTarget | null {
  const job = dwarf.job;
  if (!job) return null;

  const jobWithTarget = job as typeof job & {
    building?: IBuilding;
    buildJob?: { building?: IBuilding };
    plant?: IBuilding;
    forest?: IBuilding;
    field?: IBuilding;
  };
  const building = jobWithTarget.building
    ?? jobWithTarget.buildJob?.building
    ?? jobWithTarget.plant
    ?? jobWithTarget.forest
    ?? jobWithTarget.field;
  if (building) return building;

  const entityService = EntityService.Instance;
  const construction = entityService?.constructions?.find(item => item.job === job);
  if (construction) return construction;

  return entityService?.buildings?.find(item =>
    item.position.x === job.position.x && item.position.y === job.position.y,
  ) ?? null;
}
