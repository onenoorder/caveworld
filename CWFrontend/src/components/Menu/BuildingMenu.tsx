import React, { useState } from 'react';
import { ItemIds } from '_utilities/Enums';
import { PlacementService } from '_services/index';
import { usePrerequisiteGate, GatedIcon, GATE_MANIFEST } from './usePrerequisiteGate';
import { RequirementRow } from '_buildings/prerequisites/EvaluatePrerequisites';

// CAV-017 (UX design): the bottom building strip — the 20 player-placeable
// building icons extracted from GameComponent (order, src, alt, widths
// 40|60 × 40, float left, objectFit scale-down preserved verbatim). Display +
// click gating only: the icon gate is the visualization (≤ one 100ms poll
// stale); PlacementService.TryBuild is the placement authority (architecture
// D3/D4). Mines and dig/stair strips stay in GameComponent; the toolbar
// <button>/keyboard refactor stays out (style-guide future work).
// Zero-requirement icons (plants) render exactly as today: native title, no
// popover, never disabled. Read-only: nothing writes to services (AC-5).
//
// The one directed visual delta: image-rendering: pixelated on all 20 icons
// (style-guide "Icon rendering" rule — the extracted markup omits it today).

const COLORS = {
  parchment: '#f4e8c8',
  parchmentDim: '#a07f4f',
  caveRim: '#5b3a1a',
  caveSoil: '#3a2510',
  mossGreen: '#5b8a2a',
  rustRed: '#a04020',
};

const FONT_STACK = "'PixelOperator', 'VT323', 'Press Start 2P', monospace";

function ItemLabel(itemType: ItemIds): string {
  // ItemIds is a numeric enum: the reverse mapping resolves the config name
  // (the same string the rows were built from).
  const label = ItemIds[itemType];
  return typeof label === 'string' ? label : 'item';
}

function IconImageStyle(icon: GatedIcon): React.CSSProperties {
  // Markup verbatim from GameComponent — width (40|60), height 40, float
  // left, objectFit scale-down — plus the directed pixelated delta. Unmet
  // adds the style-guide disabled token on the <img>: grayscale(40%) + a
  // parchment-dim 1px outline ring. Perceivable, never display:none.
  const style: React.CSSProperties = {
    width: icon.width,
    height: 40,
    float: 'left',
    objectFit: 'scale-down',
    imageRendering: 'pixelated' as any,
  };
  if (icon.state === 'unmet') {
    style.filter = 'grayscale(40%)';
    style.outline = `1px solid ${COLORS.parchmentDim}`;
  }
  return style;
}

function AriaLabel(icon: GatedIcon): string {
  // UX a11y contract: met → "<Name>. Requirements met." / unmet →
  // "<Name>. Needs N X, M Y. Materials short." (rows in config order).
  if (icon.state !== 'unmet') {
    return `${icon.alt}. Requirements met.`;
  }
  const needs = icon.evaluation.rows
    .map(row => `${row.count} ${ItemLabel(row.itemType)}`)
    .join(', ');
  return `${icon.alt}. Needs ${needs}. Materials short.`;
}

function PopoverRow({ row, isLast }: { row: RequirementRow; isLast: boolean }): JSX.Element {
  // 28px flex row: 2px left edge accent + glyph carry the tint (their
  // text-level contrast on cave-soil is below AA); name and count stay
  // parchment. Rows keep config order (never re-sorted).
  return (
    <div
      data-item-id={ItemLabel(row.itemType)}
      data-met={row.met ? 'true' : 'false'}
      style={{
        display: 'flex',
        alignItems: 'center',
        height: 28,
        padding: '0 8px',
        boxSizing: 'border-box',
        borderBottom: isLast ? undefined : `1px solid ${COLORS.caveRim}`,
        borderLeft: `2px solid ${row.met ? COLORS.mossGreen : COLORS.rustRed}`,
      }}
    >
      <span aria-hidden="true" style={{ width: 12, flex: 'none', textAlign: 'center', color: row.met ? COLORS.mossGreen : COLORS.rustRed }}>
        {row.met ? '+' : '-'}
      </span>
      <span style={{ flex: 1, paddingLeft: 6, whiteSpace: 'nowrap', color: COLORS.parchment }}>
        {ItemLabel(row.itemType)}
      </span>
      <span
        data-have={row.have}
        data-required={row.count}
        style={{ fontSize: 16, fontVariantNumeric: 'tabular-nums', marginLeft: 8, color: COLORS.parchment }}
      >
        {row.have}/{row.count}
      </span>
    </div>
  );
}

// Left offset of an icon inside the strip = the summed manifest widths before
// it — the popover anchors left-aligned to its icon without measuring DOM.
// An alt outside the manifest cannot be hovered (the state only ever comes
// from a rendered icon); it degrades to offset 0 rather than carrying an
// unreachable defensive branch.
function StripOffset(alt: string): number {
  const index = GATE_MANIFEST.findIndex(entry => entry.alt === alt);
  return GATE_MANIFEST.slice(0, Math.max(index, 0)).reduce((sum, entry) => sum + entry.width, 0);
}

export function BuildingMenu(): JSX.Element {
  const { icons } = usePrerequisiteGate();
  const [hoveredAlt, setHoveredAlt] = useState<string | null>(null);

  const hoveredIcon = hoveredAlt === null
    ? null
    : (icons.find(icon => icon.alt === hoveredAlt && icon.evaluation.rows.length > 0) ?? null);

  return (
    <div data-testid="building-menu" style={{ width: '100%', height: 40, position: 'absolute', bottom: 0 }}>
      {hoveredIcon && (
        <div
          className="prereq-popover"
          aria-hidden="true"
          style={{
            position: 'absolute',
            bottom: 44,
            left: StripOffset(hoveredIcon.alt),
            width: 'max-content',
            minWidth: 176,
            maxWidth: 240,
            background: COLORS.caveSoil,
            border: `1px solid ${COLORS.caveRim}`,
            color: COLORS.parchment,
            boxSizing: 'border-box',
            fontFamily: FONT_STACK,
            fontSize: 14,
            zIndex: 3,
          }}
        >
          <div style={{
            height: 28,
            lineHeight: '28px',
            padding: '0 8px',
            borderBottom: `1px solid ${COLORS.caveRim}`,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}>{hoveredIcon.alt}</div>
          {hoveredIcon.evaluation.rows.map((row, index) => (
            <PopoverRow key={index} row={row} isLast={index === hoveredIcon.evaluation.rows.length - 1} />
          ))}
        </div>
      )}
      {icons.map(icon =>
        icon.state === 'free' ? (
          <img
            key={icon.alt}
            className="building-menu-icon"
            data-testid="menu-icon"
            data-building-id={icon.id}
            data-gate-state="free"
            style={IconImageStyle(icon)}
            alt={icon.alt}
            title={icon.title}
            src={icon.src}
            onClick={() => PlacementService.Instance.PlaceBuilding(icon.id)}
          />
        ) : (
          <span
            key={icon.alt}
            className="building-menu-icon"
            data-testid="menu-icon"
            data-building-id={icon.id}
            data-gate-state={icon.state}
            aria-label={AriaLabel(icon)}
            style={{ position: 'relative', float: 'left', width: icon.width, height: 40 }}
          >
            <img
              style={IconImageStyle(icon)}
              alt={icon.alt}
              src={icon.src}
              onClick={() => {
                // Click-ignore when unmet (AC-3's first guard). The popover
                // still opens — it IS the explanation; TryBuild is the
                // backstop authority for any non-menu path.
                if (icon.state !== 'unmet') {
                  PlacementService.Instance.PlaceBuilding(icon.id);
                }
              }}
              onMouseEnter={() => setHoveredAlt(icon.alt)}
              onMouseLeave={() => setHoveredAlt(current => (current === icon.alt ? null : current))}
              onFocus={() => setHoveredAlt(icon.alt)}
            />
          </span>
        )
      )}
    </div>
  );
}

export default BuildingMenu;
