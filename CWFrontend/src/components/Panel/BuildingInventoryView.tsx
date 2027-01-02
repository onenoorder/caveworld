import React, { useId } from 'react';
import { BuildingPanelView } from './panelViews';
import { SlotStatus } from '_buildings/inventory/IInventory';
import { STACK_SIZE_LIMIT } from '_buildings/inventory/IInventory';
import { ItemIds } from '_utilities/Enums';

// CAV-034 (UD3/render DOM contract): the Working row — the panel layer's
// FIRST interactive control. Native radio pair (real form controls: the
// browser exposes aria-checked, Tab/arrows/Space, one change per toggle —
// clicking the checked option fires nothing, writes are idempotent by
// construction). Zero JS keyboard code; the On/Off text is the visible,
// non-color state channel; state flips arrive through the view on the
// existing 100 ms selection poll. Comment-contract: first interactive
// control in the panel layer, write goes through the single
// SetBuildingOperational seam, keyboard is native.

interface BuildingInventoryViewProps {
  view: BuildingPanelView;
  onSetOperational?: (on: boolean) => void;
}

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

export function BuildingInventoryView({ view, onSetOperational }: BuildingInventoryViewProps): JSX.Element {
  // CAV-034 (UD3): useId names the radio group per mounted-panel instance —
  // only one panel exists at runtime, but jsdom tests mount several and a
  // static name would merge their radios (checked-state interference).
  const radioGroupName = useId();
  const workingLabelId = `${radioGroupName}-working`;
  return (
    <ul className="panel__rows" data-testid="building-rows" style={{ listStyle: 'none', margin: 0, padding: 0, overflowY: 'auto' }}>
      {view.slots.length > 0 && (
        <li className="row" data-building-state={view.isBuilt ? 'built' : 'under-construction'} style={rowStyle}>
          <span className="row__label" style={labelStyle}>Status</span>
          <span className="row__value" style={valueStyle}>{view.isBuilt ? 'Built' : 'Under construction'}</span>
        </li>
            )}
      {/* CAV-042: construction-goods rows — directly under Status (phase-first
          ordering, UX layout): one row per requirement line while the building
          is under construction and the projection carries >= 1 line. Columns
          copy the slot-row rhythm (name / 16px tabular count / 52px status
          word) minus the 24px fill cell — requirement lines are not inventory
          slots. Multi-channel missing marker (AC4/AC5): the count pair
          (numbers), the dim "Missing" word (text), dim color — never color
          alone. Gating rides the view fields only (AC6/AC7: the mapper
          returns null once built, with no job, or with zero requirements). */}
      {(view.constructionGoods ?? []).map((good, index) => (
        <li
          className="row row--goods"
          key={`goods-${index}`}
          data-testid="construction-goods-row"
          data-goods-index={index}
          data-goods-state={good.missing > 0 ? 'missing' : 'staged'}
          style={rowStyle}
        >
          <span className="row__name" style={{ flex: 1, color: COLORS.parchment, whiteSpace: 'nowrap', overflow: 'hidden' }}>{good.itemName}</span>
          <span className="row__count" style={{ fontSize: 16, color: COLORS.parchment, textAlign: 'right', marginLeft: 8, fontVariantNumeric: 'tabular-nums' }}>
            {good.delivered}/{good.required}
          </span>
          <span className="row__status" style={{ color: COLORS.parchmentDim, minWidth: 52, textAlign: 'right', marginLeft: 8 }}>
            {good.missing > 0 ? 'Missing' : '\u00A0'}
          </span>
        </li>
      ))}
      {view.canToggle && (
        <li
          className="row row--operational"
          data-testid="operational-row"
          data-operational={view.isOperational ? 'on' : 'off'}
          style={rowStyle}
        >
          <span className="row__label" id={workingLabelId} style={labelStyle}>Working</span>
          <div role="radiogroup" aria-labelledby={workingLabelId} style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>
              <input
                type="radio"
                name={radioGroupName}
                value="on"
                checked={view.isOperational === true}
                onChange={() => onSetOperational?.(true)}
                style={radioStyle}
              />
              <span style={view.isOperational === true ? optionTextCheckedStyle : optionTextStyle}>On</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>
              <input
                type="radio"
                name={radioGroupName}
                value="off"
                checked={view.isOperational === false}
                onChange={() => onSetOperational?.(false)}
                style={radioStyle}
              />
              <span style={view.isOperational === false ? optionTextCheckedStyle : optionTextStyle}>Off</span>
            </label>
          </div>
        </li>
            )}
      {/* CAV-042: the Workers group — the Residents row pattern applied to
          job rosters (family-gated: factories, mines, planted plants). First
          row labeled "Workers" (the On/Off radio row is "Working" — the near
          collision is avoided by design), subsequent rows blank-labeled; the
          explicit dim "No workers" empty state renders INSIDE the section
          (text, not an absence — AC3). Gating rides view.showWorkers only. */}
      {view.showWorkers && (
        view.workers && view.workers.length > 0
          ? view.workers.map((worker, index) => (
              <li
                className="row row--worker"
                key={`worker-${index}`}
                data-testid="workers-row"
                data-worker-index={index}
                style={rowStyle}
              >
                <span className="row__label" style={labelStyle}>{index === 0 ? 'Workers' : ''}</span>
                <span className="row__value" style={valueStyle}>{worker}</span>
              </li>
            ))
          : (
              <li className="row row--worker row--no-workers" data-testid="workers-row" data-no-workers style={rowStyle}>
                <span className="row__label" style={labelStyle}>Workers</span>
                <span className="row__value row__value--dim" style={{ ...valueStyle, color: COLORS.parchmentDim }}>No workers</span>
              </li>
            )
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

// CAV-034 (UD3): the radio's on-palette accent (the checked dot renders in
// parchment); font inherit + pointer cursor keep the control in the panel
// register. `font: inherit` overrides the browser's form-control font.
const radioStyle: React.CSSProperties = {
  accentColor: COLORS.parchment,
  font: 'inherit',
  cursor: 'pointer',
  margin: 0,
};

// UD3: the checked option's text is BOLD (Style Guide — bold is reserved
// for the single currently-selected thing in a panel); unchecked text stays
// parchment (readable = available), never parchment-dim (dim is the
// disabled/hints register — an available choice must not look disabled).
const optionTextStyle: React.CSSProperties = {
  color: COLORS.parchment,
  marginLeft: 4,
};

const optionTextCheckedStyle: React.CSSProperties = {
  color: COLORS.parchment,
  marginLeft: 4,
  fontWeight: 'bold',
};

export default BuildingInventoryView;
