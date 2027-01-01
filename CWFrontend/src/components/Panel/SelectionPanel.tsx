import React from 'react';
import { useSelection } from './useSelection';
import { GetBuildingPanelView, GetDwarfJobTarget, GetDwarfPanelView, SetBuildingOperational } from './panelViews';
import { BuildingInventoryView } from './BuildingInventoryView';
import { DwarfCarriedView } from './DwarfCarriedView';
import { InteractionService } from '_services/index';

// The panel mounts only while a selection exists. Its header announces the
// selected entity, and its body shows building slots or dwarf details/actions.
// CAV-034 (architecture D5): the contract gains exactly ONE write path —
// the On/Off radio's change events flow through the single exported seam
// helper. The panel component itself stays render-thin: it wires the
// callback, it never touches services directly.

const COLORS = {
  parchment: '#f4e8c8',
  parchmentDim: '#a07f4f',
  caveRim: '#5b3a1a',
  caveSoil: '#3a2510',
};

export function SelectionPanel(): JSX.Element | null {
  const { entity } = useSelection();

  if (entity === null)
    return null;

  // Structural narrowing (same 'in' checks ClassifyEntity performs — TS
  // narrows unions through them). The service only ever selects buildings or
  // dwarfs and construction markers. Other entities (stairs) are deselected
  // by TryInteract, so the final branch remains defensive.
  if ('inventory' in entity) {
    const view = GetBuildingPanelView(entity);
    return (
      <aside
        className="panel"
        data-testid="selection-panel"
        data-entity-view="building"
        aria-label="Selected building inventory"
        style={panelStyle}
      >
        <header className="panel__header" aria-live="polite" style={headerStyle}>{view.name}</header>
        {/* CAV-034 (architecture D5): the write wiring — the panel's only
            service-side write, through the pure seam helper. */}
        <BuildingInventoryView view={view} onSetOperational={(on) => SetBuildingOperational(entity, on)} />
      </aside>
    );
  }

  if ('kind' in entity) {
    const view = GetDwarfPanelView(entity);
    const jobTarget = GetDwarfJobTarget(entity);
    const home = entity.home;
    return (
      <aside
        className="panel"
        data-testid="selection-panel"
        data-entity-view="dwarf"
        aria-label="Selected dwarf"
        style={panelStyle}
      >
        <header className="panel__header" aria-live="polite" style={headerStyle}>{`${view.kindLabel} #${view.index + 1}`}</header>
        <DwarfCarriedView
          view={view}
          onSelectJob={jobTarget ? () => InteractionService.Instance.Select(jobTarget) : undefined}
          onSelectHome={home ? () => InteractionService.Instance.Select(home) : undefined}
        />
      </aside>
    );
  }

  if ('job' in entity) {
    return (
      <aside
        className="panel"
        data-testid="selection-panel"
        data-entity-view="job"
        aria-label="Selected job"
        style={panelStyle}
      >
        <header className="panel__header" aria-live="polite" style={headerStyle}>{entity.job.name}</header>
      </aside>
    );
  }

  // 'other' — the service never selects such entities (TryInteract deselects
  // on 'other'), so this is unreachable defensive rendering: an empty body
  // under the entity name would be dishonest. Return null (no panel) —
  // matching the service's fail-safe no-selection policy.
  return null;
}

const panelStyle: React.CSSProperties = {
  position: 'absolute',
  right: 0,
  top: 0,
  width: '20%',
  height: 'calc(100% - 104px)',
  background: COLORS.caveSoil,
  border: `1px solid ${COLORS.caveRim}`,
  color: COLORS.parchment,
  boxSizing: 'border-box',
  // Style Guide: bitmap-style monospace — never a silent sans-serif fallback.
  fontFamily: "'PixelOperator', 'VT323', 'Press Start 2P', monospace",
  display: 'flex',
  flexDirection: 'column',
};

const headerStyle: React.CSSProperties = {
  height: 32,
  lineHeight: '32px',
  padding: '0 8px',
  borderBottom: `1px solid ${COLORS.caveRim}`,
  fontSize: 14,
  color: COLORS.parchment,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  flex: 'none',
};

export default SelectionPanel;
