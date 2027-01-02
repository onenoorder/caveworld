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

function makeGoods(overrides: Partial<{ delivered: number; required: number }> = {}) {
  return [
    // The CAV-040 Woodworks shape: a shortfall line and a staged line.
    { itemName: 'Planks', delivered: 12, required: 16, missing: 4, ...overrides },
    { itemName: 'Brick', delivered: 12, required: 12, missing: 0, ...overrides },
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
    // CAV-042 defaults: a built factory — workers section open + one worker,
    // goods section closed (the F1 render panel state).
    showWorkers: true,
    workers: ['Green Dwarf #3'],
    constructionGoods: null,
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

// CAV-042 suite BIV-W (test design D1-D7, D10): the Workers group and the
// construction-goods rows' DOM contract. The component receives plain view
// data; assertions target text/attrs/hooks, never color values (multi-
// channel rule; the palette itself is review-owned against the renders).
describe('BuildingInventoryView workers + goods rows (CAV-042 BIV-W)', () => {
  it('BIV-W1 (D1): built factory with one worker - labeled first row, Residents-row anatomy', () => {
    // Arrange - the F1 render panel.
    const view = makeView({ workers: ['Green Dwarf #3'] });

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert - testid hook, worker index, label only on the first row.
    const rows = container.querySelectorAll('[data-testid="workers-row"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute('data-worker-index', '0');
    expect(rows[0].querySelector('.row__label')!.textContent).toBe('Workers');
    expect(rows[0].querySelector('.row__value')!.textContent).toBe('Green Dwarf #3');
    expect(rows[0]).not.toHaveAttribute('data-no-workers');
  });

  it('BIV-W2 (D1): multiple workers - first row labeled, subsequent rows blank-labeled in view order', () => {
    // Arrange - the F2 render panel (a plant's harvest crew).
    const view = makeView({ workers: ['Red Dwarf #1', 'Blue Dwarf #2', 'Green Dwarf #5'] });

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert
    const rows = container.querySelectorAll('[data-testid="workers-row"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].querySelector('.row__label')!.textContent).toBe('Workers');
    expect(rows[1].querySelector('.row__label')!.textContent).toBe('');
    expect(rows[2].querySelector('.row__label')!.textContent).toBe('');
    expect(rows[1]).toHaveAttribute('data-worker-index', '1');
    expect(rows[2]).toHaveAttribute('data-worker-index', '2');
    expect(rows[1].querySelector('.row__value')!.textContent).toBe('Blue Dwarf #2');
    expect(rows[2].querySelector('.row__value')!.textContent).toBe('Green Dwarf #5');
  });

  it('BIV-W3 (D2): empty roster under an open gate - the dim "No workers" row with its state hook', () => {
    // Arrange - the F3/F8 render panel.
    const view = makeView({ workers: [] });

    // Act
    render(<BuildingInventoryView view={view} />);

    // Assert - text, not an absence; hook mirrors data-no-residents.
    const row = screen.getByTestId('workers-row');
    expect(row).toHaveAttribute('data-no-workers');
    expect(row.querySelector('.row__value')!.textContent).toBe('No workers');
  });

  it('BIV-W4 (D7): a closed family gate hides the section entirely (planting phase)', () => {
    // Arrange - showWorkers false is the mapper's planting-phase verdict.
    const view = makeView({ showWorkers: false });

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert - hidden means hidden: zero workers-row nodes.
    expect(container.querySelectorAll('[data-testid="workers-row"]')).toHaveLength(0);
    expect(screen.queryByText('No workers')).toBeNull();
    expect(screen.queryByText('Workers')).toBeNull();
  });

  it('BIV-W5 (D3): goods rows - shortfall line carries count pair + Missing word + state hook; staged line carries none', () => {
    // Arrange - the F4 render panel: partial staging.
    const view = makeView({ isBuilt: false, state: 0, constructionGoods: makeGoods() });

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert - one row per line, requirements order, per-row state channel.
    const rows = container.querySelectorAll('[data-testid="construction-goods-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('data-goods-index', '0');
    expect(rows[0]).toHaveAttribute('data-goods-state', 'missing');
    expect(rows[0].querySelector('.row__name')!.textContent).toBe('Planks');
    expect(rows[0].querySelector('.row__count')!.textContent).toBe('12/16');
    expect(rows[0].querySelector('.row__status')!.textContent).toBe('Missing');
    expect(rows[1]).toHaveAttribute('data-goods-index', '1');
    expect(rows[1]).toHaveAttribute('data-goods-state', 'staged');
    expect(rows[1].querySelector('.row__count')!.textContent).toBe('12/12');
    expect(rows[1].querySelector('.row__status')!.textContent).toBe('\u00A0');
    expect(screen.queryByText('Missing')).not.toBeNull();
  });

  it('BIV-W6 (AC5): a fully staged list shows plain pairs - no Missing word anywhere', () => {
    // Arrange - the F5 render panel.
    const view = makeView({
      isBuilt: false,
      state: 0,
      constructionGoods: [
        { itemName: 'Planks', delivered: 16, required: 16, missing: 0 },
        { itemName: 'Brick', delivered: 12, required: 12, missing: 0 },
      ],
    });

    // Act
    render(<BuildingInventoryView view={view} />);

    // Assert
    const rows = Array.from(document.querySelectorAll('[data-testid="construction-goods-row"]'));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveAttribute('data-goods-state', 'staged');
    }
    expect(screen.queryByText('Missing')).toBeNull();
  });

  it('BIV-W7 (D4): the built view renders zero goods rows (AC6, the hard built-gate)', () => {
    // Arrange - constructionGoods null under an open workers section.
    const view = makeView({ isBuilt: true, constructionGoods: null });

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert
    expect(container.querySelectorAll('[data-testid="construction-goods-row"]')).toHaveLength(0);
    expect(screen.getByText('Built')).toBeInTheDocument();
  });

  it('BIV-W8 (D6): row order is Status, then goods, then Working, then Workers, then slots (the render contract)', () => {
    // Arrange - every section populated at once.
    const view = makeView({
      isBuilt: false,
      state: 0,
      constructionGoods: makeGoods(),
      workers: ['Green Dwarf #3'],
    });

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert - the UX layout: phase-first goods, workers before slots.
    const order = Array.from(container.querySelector('[data-testid="building-rows"]')!.children).map(node =>
      (node as HTMLElement).className);
    expect(order.indexOf('row row--goods')).toBeLessThan(order.indexOf('row row--operational'));
    expect(order.indexOf('row row--operational')).toBeLessThan(order.indexOf('row row--worker'));
    expect(order.indexOf('row row--worker')).toBeLessThan(order.indexOf('row row--slot'));
  });

  it('BIV-W9 (D10): poll-refresh semantics - flipping the view fields swaps the rows without a remount', () => {
    // Arrange - the staged-then-shortfall poll shape; the pair/state flip is
    // exactly what the 100 ms poll shows, no timers involved.
    const staged: BuildingPanelView['constructionGoods'] = [
      { itemName: 'Planks', delivered: 16, required: 16, missing: 0 },
      { itemName: 'Brick', delivered: 12, required: 12, missing: 0 },
    ];
    const short: BuildingPanelView['constructionGoods'] = [
      { itemName: 'Planks', delivered: 12, required: 16, missing: 4 },
      { itemName: 'Brick', delivered: 12, required: 12, missing: 0 },
    ];
    const first = render(<BuildingInventoryView view={makeView({ isBuilt: false, state: 0, constructionGoods: staged })} />);
    expect(screen.queryByText('Missing')).toBeNull();

    // Act - the poll hands the component a fresh view object.
    first.rerender(<BuildingInventoryView view={makeView({ isBuilt: false, state: 0, constructionGoods: short })} />);

    // Assert - same rows, new state channels.
    const rows = document.querySelectorAll('[data-testid="construction-goods-row"]');
    expect(rows[0]).toHaveAttribute('data-goods-state', 'missing');
    expect(rows[0].querySelector('.row__count')!.textContent).toBe('12/16');
    expect(rows[0].querySelector('.row__status')!.textContent).toBe('Missing');
  });
});
