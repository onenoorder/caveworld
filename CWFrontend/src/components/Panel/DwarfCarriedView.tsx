import React from 'react';
import { DwarfPanelView } from './panelViews';
import { DwarfKind } from '_utilities/Enums';
import { ItemIds } from '_utilities/Enums';

// CAV-021 (UX design): the dwarf panel body — the Kind and Carried rows plus
// the CAV-033 state rows (Goal and Job) inside a 3px kind-color left-border
// accent on the body container (one accent, never per-row stripes). Carried
// format is the CAV-019 UD2 contract verbatim: `${count} × ${item}`; the
// explicit empty-handed state renders for carriedCount === 0 AND for the
// absent-contract fallback (D6). CAV-033: Goal/Job render the view-model
// labels; the mapper's fallbacks ('Idle' goal / 'None' job) render as the
// dim explicit states. Job and Home rows are selectable when their targets
// exist.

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

interface DwarfCarriedViewProps {
  view: DwarfPanelView;
  onSelectJob?: () => void;
  onSelectHome?: () => void;
}

export function DwarfCarriedView({ view, onSelectJob, onSelectHome }: DwarfCarriedViewProps): JSX.Element {
  return (
    <div className="panel__body" data-dwarf-kind={view.kind} style={{ borderLeft: `3px solid ${KIND_ACCENTS[view.kind]}` }}>
      <ul className="panel__rows" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        <li className="row" style={rowStyle}>
          <span className="row__label" style={labelStyle}>Kind</span>
          <span className="row__value" data-dwarf-kind style={valueStyle}>{view.kindLabel}</span>
        </li>
        <li
          className="row row--goal"
          data-goal
          style={{ ...rowStyle, height: 'auto', alignItems: 'flex-start', paddingTop: 6, paddingBottom: 6 }}
        >
          <span className="row__label" style={labelStyle}>Goal</span>
          <span
            className="row__value"
            style={{
              ...valueStyle,
              whiteSpace: 'normal',
              overflowWrap: 'anywhere',
              textAlign: 'right',
              ...(view.goalLabel === 'Idle' ? { color: COLORS.parchmentDim } : {}),
            }}
          >
            {view.goalLabel}
          </span>
        </li>
        <li className="row row--job" data-job style={rowStyle}>
          <span className="row__label" style={labelStyle}>Job</span>
          {onSelectJob ? (
            <button type="button" className="row__value row__value--link" aria-label={`Select job ${view.jobLabel}`} onClick={onSelectJob} style={linkStyle}>
              {view.jobLabel}
            </button>
          ) : (
            <span className="row__value" style={view.jobLabel === 'None' ? { ...valueStyle, color: COLORS.parchmentDim } : valueStyle}>
              {view.jobLabel}
            </span>
          )}
        </li>
        <li className="row row--home" data-home style={rowStyle}>
          <span className="row__label" style={labelStyle}>Home</span>
          {onSelectHome && view.homeName ? (
            <button type="button" className="row__value row__value--link" aria-label={`Select home ${view.homeName}`} onClick={onSelectHome} style={linkStyle}>
              {view.homeName}
            </button>
          ) : (
            <span className="row__value" style={view.homeName ? valueStyle : { ...valueStyle, color: COLORS.parchmentDim }}>
              {view.homeName ?? 'Homeless'}
            </span>
          )}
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

const linkStyle: React.CSSProperties = {
  ...valueStyle,
  border: 0,
  padding: 0,
  background: 'none',
  font: 'inherit',
  textDecoration: 'underline',
  textUnderlineOffset: 2,
  cursor: 'pointer',
};

export default DwarfCarriedView;
