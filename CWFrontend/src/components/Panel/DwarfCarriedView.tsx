import React from 'react';
import { DwarfPanelView } from './panelViews';
import { DwarfKind } from '_utilities/Enums';
import { ItemIds } from '_utilities/Enums';

// CAV-021 (UX design): the dwarf panel body — exactly two rows (Kind and
// Carried) inside a 3px kind-color left-border accent on the body container
// (one accent, never per-row stripes). Carried format is the CAV-019 UD2
// contract verbatim: `${count} × ${item}`; the explicit empty-handed state
// renders for carriedCount === 0 AND for the absent-contract fallback (D6).

const COLORS = {
  parchment: '#f4e8c8',
  parchmentDim: '#a07f4f',
  caveRim: '#5b3a1a',
  caveSoil: '#3a2510',
  rustRed: '#a04020',
  mossGreen: '#5b8a2a',
  quarryBlue: '#3a6a8a',
};

// DwarfKind → kind-color chrome-register analogue (UX design): the sprite
// kind colors mapped onto the on-palette accent tokens.
const KIND_ACCENTS: Record<DwarfKind, string> = {
  [DwarfKind.RED]: COLORS.rustRed,
  [DwarfKind.GREEN]: COLORS.mossGreen,
  [DwarfKind.BLUE]: COLORS.quarryBlue,
};

function CarriedRow({ view }: { view: DwarfPanelView }): JSX.Element {
  const carrying = view.hasCarriedContract && view.carriedItem !== null && view.carriedCount > 0;

  return (
    <li className="row" data-carried style={rowStyle}>
      <span className="row__label" style={labelStyle}>Carried</span>
      {carrying ? (
        <span className="row__value" style={valueStyle}>
          <span style={{ fontSize: 16, fontVariantNumeric: 'tabular-nums' }}>{view.carriedCount}</span>
          {' × '}
          {ItemIds[view.carriedItem as ItemIds]}
        </span>
      ) : (
        <span className="row__value row__value--dim" style={{ ...valueStyle, color: COLORS.parchmentDim }}>Empty-handed</span>
      )}
    </li>
  );
}

export function DwarfCarriedView({ view }: { view: DwarfPanelView }): JSX.Element {
  return (
    <div className="panel__body" data-dwarf-kind={view.kind} style={{ borderLeft: `3px solid ${KIND_ACCENTS[view.kind]}` }}>
      <ul className="panel__rows" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        <li className="row" style={rowStyle}>
          <span className="row__label" style={labelStyle}>Kind</span>
          <span className="row__value" data-dwarf-kind style={valueStyle}>{view.kindLabel}</span>
        </li>
        <li className="row row--home" data-home style={rowStyle}>
          <span className="row__label" style={labelStyle}>Home</span>
          <span
            className="row__value"
            style={view.homeName ? valueStyle : { ...valueStyle, color: COLORS.parchmentDim }}
          >
            {view.homeName ?? 'Homeless'}
          </span>
        </li>
        <CarriedRow view={view} />
      </ul>
    </div>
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

export default DwarfCarriedView;
