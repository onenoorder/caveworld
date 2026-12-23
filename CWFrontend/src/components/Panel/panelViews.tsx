import { IBuilding } from '_buildings/index';
import { IDwarf } from '_dwarfs/index';
import { SlotView } from '_buildings/inventory/IInventory';
import { ItemIds, DwarfKind } from '_utilities/Enums';
import { EntityService, InventoryService } from '_services/index';

// CAV-021 (architecture D5/D6): pure view-model mapping for the selection
// panel. Data-in/data-out — no React, no Three.js, no state. Every value is
// read through the existing service seams (GetBuildingStock, the CAV-019
// carried fields, EntityService.dwarfs) and never re-derived here: slot status
// already arrives projected from the seam (CAV-020 S1), stacking rules stay
// upstream, and the panel components render exactly this shape.

export interface BuildingPanelView {
  name: string;
  state: number;
  slots: SlotView[];
  isHouse?: boolean;
  residents?: string[];
  residentLabels?: string[];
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
}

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
    slots: InventoryService.Instance.GetBuildingStock(building),
    isHouse,
    residents,
    residentLabels: residents,
  };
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
  };
}
