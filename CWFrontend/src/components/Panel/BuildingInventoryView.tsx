import React from 'react';
import { BuildingPanelView } from './panelViews';
import { SlotStatus } from '_buildings/inventory/IInventory';
import { STACK_SIZE_LIMIT } from '_buildings/inventory/IInventory';
import { ItemIds } from '_utilities/Enums';

// CAV-021 (UX design): the building panel body — one row per inventory slot
// plus the status row. Thin render of the BuildingPanelView: no status logic
// here (SlotView.status arrives projected from the seam), no slot math beyond
// the literal 64-cap display and the cell fill height.
//
// AC2 encoding — three independent channels, color never alone: cell fill
// presence/height (shape), count text (exact number), status word (category).

// Style Guide cave palette (hex values are the source of truth until a CSS
// variables layer exists — Style Guide "Token / Variable Plan").
const COLORS = {
  parchment: '#f4e8c8',
  parchmentDim: '#a07f4f',
  caveRim: '#5b3a1a',
  caveSoil: '#3a2510',
};

const STATUS_LABELS: Record<SlotStatus, string> = {
  [SlotStatus.Empty]: 'Empty',
  [SlotStatus.Partial]: 'Partial',
  [SlotStatus.Full]: 'Full',
};

const CELL_SIZE = 24;
// AC2: fill height = count / 64 × 24px, bottom-up (parchment-dim fill).
function fillHeight(count: number): number {
  return Math.min(count, STACK_SIZE_LIMIT) / STACK_SIZE_LIMIT * CELL_SIZE;
}

export function BuildingInventoryView({ view }: { view: BuildingPanelView }): JSX.Element {
  return (
    <ul className="panel__rows" data-testid="building-rows" style={{ listStyle: 'none', margin: 0, padding: 0, overflowY: 'auto' }}>
      {view.slots.length > 0 && (
        <li className="row" data-building-state={view.state === 4 ? 'built' : 'under-construction'} style={rowStyle}>
          <span className="row__label" style={labelStyle}>Status</span>
          <span className="row__value" style={valueStyle}>{view.state === 4 ? 'Built' : 'Under construction'}</span>
        </li>
      )}
      {view.isHouse && (
        view.residents && view.residents.length > 0
          ? view.residents.map((resident, index) => (
              <li
                className="row row--resident"
                key={index}
                data-resident-index={index}
                style={rowStyle}
              >
                <span className="row__label" style={labelStyle}>{index === 0 ? 'Residents' : ''}</span>
                <span className="row__value" style={valueStyle}>{resident}</span>
              </li>
            ))
          : (
              <li className="row row--resident row--no-residents" data-no-residents style={rowStyle}>
                <span className="row__label" style={labelStyle}>Residents</span>
                <span className="row__value row__value--dim" style={{ ...valueStyle, color: COLORS.parchmentDim }}>No residents</span>
              </li>
            )
      )}
      {view.slots.map((slot, index) => {
        const status = slot.status;
        const itemName = slot.itemType === null ? '—' : ItemIds[slot.itemType];
        return (
          <li
            className="row row--slot"
            key={index}
            data-slot-index={index}
            data-slot-status={status}
            style={rowStyle}
          >
            <span
              className="cell"
              aria-hidden="true"
              style={{ display: 'inline-block', position: 'relative', width: CELL_SIZE, height: CELL_SIZE, minWidth: CELL_SIZE, outline: `1px solid ${COLORS.caveRim}`, marginRight: 8 }}
            >
              {status !== SlotStatus.Empty && (
                <span
                  className="cell__fill"
                  style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: fillHeight(slot.count), background: COLORS.parchmentDim }}
                />
              )}
            </span>
            <span className="row__name" style={{ flex: 1, color: COLORS.parchment, whiteSpace: 'nowrap', overflow: 'hidden' }}>{itemName}</span>
            <span className="row__count" style={{ fontSize: 16, color: COLORS.parchment, textAlign: 'right', marginLeft: 8, fontVariantNumeric: 'tabular-nums' }}>
              {slot.count}/{STACK_SIZE_LIMIT}
            </span>
            <span className="row__status" style={{ color: COLORS.parchmentDim, minWidth: 52, textAlign: 'right', marginLeft: 8 }}>{STATUS_LABELS[status]}</span>
          </li>
        );
      })}
      {view.slots.length === 0 && (
        <li className="row row--note" style={rowStyle}>
          <span className="row__value row__value--dim" style={{ ...valueStyle, color: COLORS.parchmentDim }}>No inventory slots</span>
        </li>
      )}
    </ul>
  );
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  minHeight: 28,
  height: 28,
  padding: '0 8px',
  borderBottom: `1px solid ${COLORS.caveRim}`,
  fontSize: 14,
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  color: COLORS.parchmentDim,
};

const valueStyle: React.CSSProperties = {
  marginLeft: 'auto',
  color: COLORS.parchment,
  whiteSpace: 'nowrap',
};

export default BuildingInventoryView;
