import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / InteractionService.test). Side-effect import —
// babel elides value imports whose bindings are never referenced, and an
// elided services entry would let the relative Panel imports enter the
// buildings barrel before the services barrel and re-fire the init cycle.
import '_services/index';
import { BuildingInventoryView } from './BuildingInventoryView';
import { BuildingPanelView } from './panelViews';
import { SlotView, SlotStatus } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';

// CAV-034 suite BIV-T (test design TC-U8..U12): the Working row's DOM
// contract — the UD3 anatomy (native radio pair, radiogroup naming, the
// data hooks), checked-state reflection, the callback contract, the
// non-family negative space, per-panel radio-group isolation, and the
// idempotent re-click. The component receives plain view data; no service
// doubles are needed (panelViews.test covers the seams, the
// panelViews.dom.test pattern).

function makeSlots(): SlotView[] {
  return [
    { itemType: ItemIds.Log, count: 20, status: SlotStatus.Partial },
    { itemType: null, count: 0, status: SlotStatus.Empty },
  ];
}

function makeView(overrides: Partial<BuildingPanelView> = {}): BuildingPanelView {
  return {
    name: 'Woodworks',
    state: 4,
    // CAV-043: the status row renders the projection's isBuilt, not state.
    isBuilt: true,
    slots: makeSlots(),
    isHouse: false,
    residents: [],
    canToggle: true,
    isOperational: true,
    ...overrides,
  };
}

describe('BuildingInventoryView Working row (CAV-034 BIV-T)', () => {
  it('BIV-T1 (TC-U8): a toggleable building renders the operational-row with the full a11y contract', () => {
    // Arrange — a factory view, default On.
    const view = makeView();

    // Act
    render(<BuildingInventoryView view={view} />);

    // Assert — the UD3 anatomy: the row hook, the live data state, the
    // named radiogroup, the two native radios with visible text labels,
    // On checked (native aria-checked exposure).
    const row = screen.getByTestId('operational-row');
    expect(row).toHaveAttribute('data-operational', 'on');
    expect(screen.getByText('Working')).toBeInTheDocument();

    const group = row.querySelector('[role="radiogroup"]');
    expect(group).not.toBeNull();
    expect(group).toHaveAttribute('aria-labelledby', expect.stringMatching(/-working$/));
    expect(document.getElementById(group!.getAttribute('aria-labelledby')!)!.textContent).toBe('Working');

    const radios = row.querySelectorAll('input[type="radio"]');
    expect(radios).toHaveLength(2);
    const on = radios[0] as HTMLInputElement;
    const off = radios[1] as HTMLInputElement;
    expect(on.value).toBe('on');
    expect(off.value).toBe('off');
    expect(on.checked).toBe(true);
    expect(off.checked).toBe(false);
    // Native controls are keyboard-operable by construction (AC7) — a
    // radio input is a real form control, not a styled div.
    expect(on.tagName).toBe('INPUT');
    // Visible text labels ride in the wrapping labels (never color-only).
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    // The checked option's text is bold; unchecked stays regular (UD3).
    expect((on.closest('label')!.querySelector('span') as HTMLElement).style.fontWeight).toBe('bold');
    expect((off.closest('label')!.querySelector('span') as HTMLElement).style.fontWeight).not.toBe('bold');
  });

  it('BIV-T2 (TC-U9): the Off radio fires the callback with false; the flipped projection renders data-operational="off"', () => {
    // Arrange — an On building; clicking Off fires one change.
    const onSetOperational = jest.fn();
    const first = render(<BuildingInventoryView view={makeView({ isOperational: true })} onSetOperational={onSetOperational} />);

    // Act
    fireEvent.click(screen.getByTestId('operational-row').querySelector('input[value="off"]')!);

    // Assert — the callback carries the requested state; re-rendering with
    // the flipped projection (the 100 ms poll shape) flips the row data.
    expect(onSetOperational).toHaveBeenCalledWith(false);
    first.unmount();
    render(<BuildingInventoryView view={makeView({ isOperational: false })} />);
    expect(screen.getByTestId('operational-row')).toHaveAttribute('data-operational', 'off');
  });

  it('BIV-T3 (TC-U9): the On radio fires the callback with true (off building, recovery path)', () => {
    // Arrange — an OFF building.
    const onSetOperational = jest.fn();
    const view = makeView({ isOperational: false });

    // Act
    render(<BuildingInventoryView view={view} onSetOperational={onSetOperational} />);
    fireEvent.click(screen.getByTestId('operational-row').querySelector('input[value="on"]')!);

    // Assert
    expect(onSetOperational).toHaveBeenCalledWith(true);
  });

  it('BIV-T4 (TC-U10): a non-family building renders no operational-row — existing rows untouched (AC6)', () => {
    // Arrange — the MainHouse shape (canToggle false from the projection).
    const view = makeView({ canToggle: false });

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert — the negative space that proves the family rule.
    expect(screen.queryByTestId('operational-row')).toBeNull();
    expect(container.querySelectorAll('[role="radiogroup"]')).toHaveLength(0);
    // The slot rows render byte-identically to the pre-CAV-034 contract.
    expect(container.querySelectorAll('[data-slot-index]')).toHaveLength(2);
    expect(screen.getByText('Partial')).toBeInTheDocument();
  });

  it('BIV-T5 (TC-U11): two mounted panels keep independent radio groups (useId)', () => {
    // Arrange — one On factory panel and one Off mine panel side by side.
    const { container } = render(
      <div>
        <BuildingInventoryView view={makeView({ name: 'Woodworks', isOperational: true })} />
        <BuildingInventoryView view={makeView({ name: 'GoldMine', isOperational: false })} />
      </div>
    );

    // Act
    const rows = container.querySelectorAll('[data-testid="operational-row"]');
    const firstName = rows[0].querySelector('input[type="radio"]')!.getAttribute('name');
    const secondName = rows[1].querySelector('input[type="radio"]')!.getAttribute('name');

    // Assert — distinct group names; each row reflects its own view; the
    // two checked states cannot interfere.
    expect(rows).toHaveLength(2);
    expect(firstName).not.toBeNull();
    expect(secondName).not.toBeNull();
    expect(firstName).not.toBe(secondName);
    expect(rows[0]).toHaveAttribute('data-operational', 'on');
    expect(rows[1]).toHaveAttribute('data-operational', 'off');
  });

  it('BIV-T6 (TC-U12): clicking the already-checked option fires no change (idempotent by construction)', () => {
    // Arrange
    const onSetOperational = jest.fn();
    render(<BuildingInventoryView view={makeView({ isOperational: true })} onSetOperational={onSetOperational} />);

    // Act — a click on the checked On radio produces no change event.
    fireEvent.click(screen.getByTestId('operational-row').querySelector('input[value="on"]')!);

    // Assert — native radio semantics: no change fired, no write.
    expect(onSetOperational).not.toHaveBeenCalled();
  });
});
