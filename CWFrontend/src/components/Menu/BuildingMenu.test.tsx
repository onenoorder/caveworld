import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import BuildingMenu from './BuildingMenu';
import { PlacementService, InventoryService, EntityService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { GATE_MANIFEST } from './usePrerequisiteGate';

// CAV-017 test design suite 5 (T-BM-01..T-BM-13): the extracted strip —
// regression-safe extraction (order/src/alt/widths verbatim, T-BM-01), the
// icon gate states + disabled tokens (AC-3 visuals), the popover contract
// (AC-1: config-order rows, glyph, have/required), click gating (T-BM-08/09),
// the a11y encodings (T-BM-10/11), and the scope guard (T-BM-13). The hook
// is driven through the real InventoryService double (same shape as the UG
// suite); PlacementService is the click seam.

function stockDouble(stock: (item: ItemIds) => number): jest.Mock {
  const spy = jest.fn(stock);
  (InventoryService as any).Instance = { CountWorldStock: spy };
  (EntityService as any).Instance = {};
  return spy;
}

function placeBuildingSpy(): jest.Mock {
  const spy = jest.fn();
  (PlacementService as any).Instance = { PlaceBuilding: spy };
  return spy;
}

// Boot-shaped board: Wood absent (blocks every bigger/biggest tier + 
// MediumHouse), Bamboo/Stone ample (small tier passes).
function bootBoard(): jest.Mock {
  return stockDouble(item => (item === ItemIds.Planks ? 0 : 999));
}

describe('BuildingMenu (CAV-017 BM)', () => {
  let placeBuilding: jest.Mock;

  beforeEach(() => {
    placeBuilding = placeBuildingSpy();
    bootBoard();
  });

  afterEach(() => {
    (PlacementService as any).Instance = undefined;
    (InventoryService as any).Instance = undefined;
    (EntityService as any).Instance = undefined;
  });

  it('T-BM-01: renders exactly 20 menu icons in manifest order with the extraction’s geometry', () => {
    // Act
    render(<BuildingMenu />);

    // Assert — order, ids, widths, srcs from the render-contract manifest.
    const icons = screen.getAllByTestId('menu-icon');
    expect(icons).toHaveLength(20);
    expect(icons.map(node => node.getAttribute('data-building-id')))
      .toEqual(GATE_MANIFEST.map(entry => String(entry.id)));
    expect(screen.getByAltText('TinyHouse')).toHaveAttribute('src', GATE_MANIFEST[0].src);
    expect(screen.getByAltText('HugeHouse')).toHaveAttribute('src', GATE_MANIFEST[4].src);
    // Gated icons carry the verbatim strip geometry (40|60 × 40).
    expect(screen.getByAltText('TinyHouse').style.width).toBe('40px');
    const bigHouseWrapper = screen.getByAltText('BigHouse').closest('[data-testid="menu-icon"]') as HTMLElement | null;
    expect(bigHouseWrapper).not.toBeNull();
    expect(bigHouseWrapper!.style.width).toBe('60px');
    // Plants keep their native titles (absence-is-honest, AC-1).
    expect(screen.getByTitle('Plant Bamboo')).toBeInTheDocument();
    expect(screen.getByTitle('Plant Tree')).toBeInTheDocument();
  });

  it('T-BM-02: an unmet icon carries data-gate-state="unmet" with grayscale + parchment-dim ring (AC-3 visual)', () => {
    // Arrange — Wood absent → MediumHouse unmet.
    render(<BuildingMenu />);

    // Act + Assert
    const img = screen.getByAltText('MediumHouse');
    const wrapper = img.closest('[data-testid="menu-icon"]');
    expect(wrapper).toHaveAttribute('data-gate-state', 'unmet');
    expect(img.style.filter).toBe('grayscale(40%)');
    expect(img.style.outline).toContain('#a07f4f'); // parchment-dim ring (jsdom keeps the hex literal)
  });

  it('T-BM-03: a met icon carries data-gate-state="met", untinted', () => {
    // Arrange
    render(<BuildingMenu />);

    // Act + Assert
    const img = screen.getByAltText('TinyHouse');
    expect(img.closest('[data-testid="menu-icon"]')).toHaveAttribute('data-gate-state', 'met');
    expect(img.style.filter).toBe('');
    expect(img.style.outline).toBe('');
  });

  it('T-BM-04: plant icons carry data-gate-state="free", native title, no popover on hover', () => {
    // Arrange
    render(<BuildingMenu />);

    // Act
    fireEvent.mouseEnter(screen.getByAltText('Bamboo'));

    // Assert — no popover appears for a zero-requirement icon.
    expect(document.querySelector('.prereq-popover')).toBeNull();
    expect(screen.queryByText('Plant Bamboo')).toBeNull();
    expect(screen.getByAltText('Bamboo').closest('[data-testid="menu-icon"]')).toHaveAttribute('data-gate-state', 'free');
  });

  it('T-BM-05: hover a met icon opens the popover — header = alt, config-order rows, glyphs, have/required (AC-1)', () => {
    // Arrange — board pinned so the rows are deterministic: Bamboo 21/20 met
    // Stone 22/4 met (CAV-041 scaffold rate).
    stockDouble(item => (item === ItemIds.Bamboo ? 21 : item === ItemIds.Stone ? 22 : 0));
    render(<BuildingMenu />);

    // Act
    fireEvent.mouseEnter(screen.getByAltText('TinyHouse'));

    // Assert — the config-order rows with glyph + exact counts.
    expect(screen.getByText('TinyHouse')).toBeInTheDocument(); // popover header
    const rows = screen.getAllByText(/^(Bamboo|Stone)$/);
    expect(rows.map(node => node.textContent)).toEqual(['Bamboo', 'Stone']);
    const bambooRow = rows[0].closest('[data-met]');
    expect(bambooRow).not.toBeNull();
    expect(bambooRow).toHaveAttribute('data-item-id', 'Bamboo');
    expect(bambooRow).toHaveAttribute('data-met', 'true');
    const count = bambooRow!.querySelector('[data-have]');
    expect(count).not.toBeNull();
    expect(count).toHaveAttribute('data-have', '21');
        expect(count).toHaveAttribute('data-required', '20');
    expect(count!.textContent).toBe('21/20');
    // Glyph channel: '+' on met rows.
    expect(bambooRow!.textContent).toContain('+');
  });

  it('T-BM-06: hover an unmet icon still opens the popover — at least one row data-met="false"', () => {
    // Arrange — the boot board: MediumHouse unmet (Wood 0/6).
    render(<BuildingMenu />);

    // Act
    fireEvent.mouseEnter(screen.getByAltText('MediumHouse'));

    // Assert — the popover IS the explanation; the Wood row is unmet.
    expect(screen.getByText('MediumHouse')).toBeInTheDocument();
    const woodRow = screen.getAllByText('Planks')[0].closest('[data-met]');
    expect(woodRow).not.toBeNull();
    expect(woodRow).toHaveAttribute('data-met', 'false');
    const woodCount = woodRow!.querySelector('[data-have]');
    expect(woodCount).not.toBeNull();
    expect(woodCount).toHaveAttribute('data-have', '0');
    // The disabled icon is perceivable (never display:none) while hovered.
    const img = screen.getByAltText('MediumHouse');
    expect(img.style.filter).toBe('grayscale(40%)');
  });

  it('T-BM-07: mouse leave hides the popover', () => {
    // Arrange
    render(<BuildingMenu />);
    fireEvent.mouseEnter(screen.getByAltText('TinyHouse'));
    expect(screen.getByText('TinyHouse')).toBeInTheDocument();

    // Act
    fireEvent.mouseLeave(screen.getByAltText('TinyHouse'));

    // Assert — the header row is the popover's only text-bearing anchor.
    expect(screen.queryByText('TinyHouse')).toBeNull();
  });

  it('T-BM-08: clicking a met icon dispatches PlaceBuilding(id)', () => {
    // Arrange
    render(<BuildingMenu />);

    // Act
    fireEvent.click(screen.getByAltText('TinyHouse'));

    // Assert — BuildingIds.TinyHouse === 1 (the enum append order).
    expect(placeBuilding).toHaveBeenCalledWith(1);
    expect(placeBuilding).toHaveBeenCalledTimes(1);
  });

  it('T-BM-09: clicking an unmet icon does NOT dispatch PlaceBuilding (AC-3 first guard)', () => {
    // Arrange — the boot board (MediumHouse unmet).
    render(<BuildingMenu />);

    // Act
    fireEvent.click(screen.getByAltText('MediumHouse'));

    // Assert
    expect(placeBuilding).not.toHaveBeenCalled();
  });

  it('T-BM-10: aria-label encodings — met and unmet per the UX contract', () => {
    // Arrange — the boot board.
    render(<BuildingMenu />);

    // Act + Assert
    expect(screen.getByAltText('TinyHouse').closest('[data-testid="menu-icon"]'))
      .toHaveAttribute('aria-label', 'TinyHouse. Requirements met.');
    expect(screen.getByAltText('MediumHouse').closest('[data-testid="menu-icon"]'))
      .toHaveAttribute('aria-label', 'MediumHouse. Needs 30 Bamboo, 6 Stone, 6 Planks. Materials short.');
  });

  it('T-BM-11: the popover is aria-hidden and gated icons carry no title (no double tooltip)', () => {
    // Arrange
    render(<BuildingMenu />);
    fireEvent.mouseEnter(screen.getByAltText('TinyHouse'));

    // Act + Assert
    expect(screen.getByText('TinyHouse').closest('.prereq-popover')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByAltText('TinyHouse')).not.toHaveAttribute('title');
    expect(screen.getByAltText('MediumHouse')).not.toHaveAttribute('title');
  });

  it('T-BM-12: all 20 icons use the browser default image rendering', () => {
    // Arrange
    render(<BuildingMenu />);

    // Act + Assert
    const alts = GATE_MANIFEST.map(entry => entry.alt);
    for (const alt of alts) {
      expect(screen.getByAltText(alt).style.imageRendering).toBe('');
    }
  });

  it('T-BM-13: scope guard — no mines or dig/stair icons inside BuildingMenu', () => {
    // Act
    render(<BuildingMenu />);

    // Act + Assert
    expect(screen.queryByAltText('Dig')).toBeNull();
    expect(screen.queryByAltText('Stair')).toBeNull();
    for (const mine of ['Coal Mine', 'Crystal Mine', 'Gold Mine', 'Iron Mine', 'Mithril Mine']) {
      expect(screen.queryByAltText(mine)).toBeNull();
    }
    expect(screen.getAllByTestId('menu-icon')).toHaveLength(20);
  });

  it('T-BM-14: keyboard focus reveals the popover (the a11y path of the hover contract)', () => {
    // Arrange
    render(<BuildingMenu />);
    expect(document.querySelector('.prereq-popover')).toBeNull();

    // Act
    fireEvent.focus(screen.getByAltText('TinyHouse'));

    // Assert — the same popover as hover; focus-out has no dedicated handler
    // (blur parity is future a11y work; mouseleave owns the hide).
    expect(screen.getByText('TinyHouse')).toBeInTheDocument();
    expect(document.querySelector('.prereq-popover')).not.toBeNull();
  });
});
