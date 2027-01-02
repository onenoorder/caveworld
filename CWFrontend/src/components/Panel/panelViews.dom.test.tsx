import React from 'react';
import { render, screen, within } from '@testing-library/react';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / InteractionService.test). Side-effect import —
// babel elides value imports whose bindings are never referenced, and an
// elided services entry would let the relative Panel imports enter the
// buildings barrel before the services barrel and re-fire the init cycle.
import '_services/index';
import { BuildingInventoryView } from './BuildingInventoryView';
import { DwarfCarriedView } from './DwarfCarriedView';
import { BuildingPanelView, DwarfPanelView } from './panelViews';
import { SlotView, SlotStatus, STACK_SIZE_LIMIT } from '_buildings/index';
import { ItemIds, DwarfKind } from '_utilities/Enums';

// CAV-021 test design suites BIV/DCV: the DOM render contract of the panel
// bodies — thin render of the pure view models. The components receive plain
// view data; no service doubles are needed (panelViews.test covers the seams).

function makeSlots(): SlotView[] {
  return [
    { itemType: ItemIds.Planks, count: 20, status: SlotStatus.Partial },
    { itemType: ItemIds.Stone, count: STACK_SIZE_LIMIT, status: SlotStatus.Full },
    { itemType: null, count: 0, status: SlotStatus.Empty },
  ];
}

function makeBuildingView(slots: SlotView[] = makeSlots(), state = 4): BuildingPanelView {
  // CAV-043: the fixture carries isBuilt explicitly — the DOM layer renders
  // the projection's answer and never re-derives it from state.
    // CAV-042: the projection defaults encode the born-built MainHouse shape —
  // no workers section (family gate closed) and no goods section (zero
  // requirements); the section suites live in BuildingInventoryView.test.
  return {
    name: 'MainHouse',
    state,
    isBuilt: state >= 4,
    slots,
    isHouse: false,
    residents: [],
    showWorkers: false,
    workers: [],
    constructionGoods: null,
  };
}

function makeDwarfView(overrides: Partial<DwarfPanelView> = {}): DwarfPanelView {
  return {
    kind: DwarfKind.RED,
    kindLabel: 'Red Dwarf',
    index: 1,
    hasCarriedContract: true,
    carriedItem: ItemIds.Stone,
    carriedCount: 3,
    homeName: 'SmallHouse',
    goalLabel: 'Dig Down',
    jobLabel: 'TinyHouse',
    ...overrides,
  };
}

describe('BuildingInventoryView (BIV)', () => {
  it('BIV-01: renders one row per slot with name, count/64, and status word', () => {
    // Arrange
    const view = makeBuildingView();

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert — AC1: item type, count, and the 64 stack capacity per row.
    const rows = container.querySelectorAll('[data-slot-index]');
    expect(rows).toHaveLength(3);

    expect(screen.getByText('Planks')).toBeInTheDocument();
    expect(screen.getByText('20/64')).toBeInTheDocument();
    expect(screen.getByText('Partial')).toBeInTheDocument();

    expect(screen.getByText('Stone')).toBeInTheDocument();
    expect(screen.getByText('64/64')).toBeInTheDocument();
    expect(screen.getByText('Full')).toBeInTheDocument();

    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('0/64')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });

  it('BIV-02: empty cells render no fill; partial/full render a fill whose height tracks count', () => {
    // Arrange
    const view = makeBuildingView();

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert — AC2: fill presence/height (shape channel).
    const fills = container.querySelectorAll('.cell__fill');
    expect(fills).toHaveLength(2); // partial + full; empty renders none

    const [partialFill, fullFill] = Array.from(fills) as HTMLElement[];
    expect(partialFill.style.height).toBe(`${(20 / STACK_SIZE_LIMIT) * 24}px`);
    expect(fullFill.style.height).toBe('24px');
  });

  it('BIV-03: the status row reports Built for state 4', () => {
    // Arrange
    const view = makeBuildingView(makeSlots(), 4);

    // Act
    render(<BuildingInventoryView view={view} />);

    // Assert
    expect(screen.getByText('Built')).toBeInTheDocument();
  });

  it('BIV-04: the status row reports Under construction for state < 4 (unbuilt)', () => {
    // Arrange — stock is always readable, 0 while unbuilt (AC1).
    const slots: SlotView[] = [
      { itemType: null, count: 0, status: SlotStatus.Empty },
    ];
    const view = makeBuildingView(slots, 0);

    // Act
    render(<BuildingInventoryView view={view} />);

    // Assert
    expect(screen.getByText('Under construction')).toBeInTheDocument();
        expect(screen.getByText('0/64')).toBeInTheDocument();
  });

  it('BIV-09 (CAV-043): the status row renders the projection — a built MINE view shows Built (state 6, isBuilt true), a mine at state 4 shows Under construction', () => {
    // Arrange — the projection now carries the family answer; the DOM layer
    // renders it verbatim. This is the regression the story fixes: a fully
    // built mine used to hit the raw `state === 4` branch and show
    // "Under construction".
    const builtMineView = { ...makeBuildingView(makeSlots(), 6), isBuilt: true };
    const midConstructionMineView = { ...makeBuildingView(makeSlots(), 4), isBuilt: false };

    // Act + Assert — both channels: the label and the data attribute.
    const first = render(<BuildingInventoryView view={builtMineView} />);
    expect(screen.getByText('Built')).toBeInTheDocument();
    expect(first.container.querySelector('[data-building-state]')!.getAttribute('data-building-state')).toBe('built');
    first.unmount();

    render(<BuildingInventoryView view={midConstructionMineView} />);
    expect(screen.getByText('Under construction')).toBeInTheDocument();
    expect(document.querySelector('[data-building-state]')!.getAttribute('data-building-state')).toBe('under-construction');
  });

  it('BIV-05: a 0-slot building renders the honest note row (plants)', () => {
    // Arrange
    const view = makeBuildingView([], 0);

    // Act
    render(<BuildingInventoryView view={view} />);

    // Assert
    expect(screen.getByText('No inventory slots')).toBeInTheDocument();
    expect(screen.queryByText('Built')).toBeNull();
    expect(screen.queryByText('Under construction')).toBeNull();
  });

  it('BIV-06: slot rows expose data-slot-index and data-slot-status for the e2e selectors', () => {
    // Arrange
    const view = makeBuildingView();

    // Act
    const { container } = render(<BuildingInventoryView view={view} />);

    // Assert — the DOM test contract (UX design): stable machine-readable hooks.
    const rows = container.querySelectorAll('.row--slot');
    expect(rows).toHaveLength(3);

    expect(rows[0]).toHaveAttribute('data-slot-index', '0');
    expect(rows[0]).toHaveAttribute('data-slot-status', 'partial');
    expect(rows[1]).toHaveAttribute('data-slot-status', 'full');
    expect(rows[2]).toHaveAttribute('data-slot-status', 'empty');
  });

  it('BIV-07: house residents render with stable resident hooks', () => {
    const view = makeBuildingView(makeSlots(), 4);
    (view as BuildingPanelView).isHouse = true;
    (view as BuildingPanelView).residents = ['Red Dwarf #1', 'Green Dwarf #2'];

    const { container } = render(<BuildingInventoryView view={view} />);

    expect(screen.getByText('Residents')).toBeInTheDocument();
    expect(screen.getByText('Red Dwarf #1')).toBeInTheDocument();
    expect(screen.getByText('Green Dwarf #2')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-resident-index]')).toHaveLength(2);
  });

  it('BIV-08: a house with no residents renders an explicit state', () => {
    const view = makeBuildingView(makeSlots(), 4);
    view.isHouse = true;
    view.residents = [];

    render(<BuildingInventoryView view={view} />);

    expect(screen.getByText('No residents')).toBeInTheDocument();
  });
});

describe('DwarfCarriedView (DCV)', () => {
  it('DCV-01: renders the Kind row and the Carried row in the CAV-019 format', () => {
    // Arrange
    const view = makeDwarfView();

    // Act
    const { container } = render(<DwarfCarriedView view={view} />);

    // Assert — AC3: kind and count (up to 6); format `N × Item` verbatim.
    // The count is its own 16px tabular span, so the contract is asserted on
    // the row's concatenated text (exactly what a screen reader announces).
    expect(screen.getByText('Red Dwarf')).toBeInTheDocument();
    const carried = container.querySelector('[data-carried]');
    expect(carried).not.toBeNull();
    expect(carried!.textContent).toBe('Carried3 × Stone');
    expect(carried!.textContent).toContain('3 × Stone');
  });

  it('DCV-02: carriedCount 0 renders the explicit Empty-handed state', () => {
    // Arrange
    const view = makeDwarfView({ carriedItem: null, carriedCount: 0 });

    // Act
    render(<DwarfCarriedView view={view} />);

    // Assert
    expect(screen.getByText('Empty-handed')).toBeInTheDocument();
    expect(screen.queryByText(/×/)).toBeNull();
  });

  it('DCV-03: an absent contract renders the empty-handed state defensively (D6)', () => {
    // Arrange
    const view = makeDwarfView({ hasCarriedContract: false, carriedItem: null, carriedCount: 0 });

    // Act
    render(<DwarfCarriedView view={view} />);

    // Assert — never parallel invented fields; the honest fallback.
    expect(screen.getByText('Empty-handed')).toBeInTheDocument();
  });

  it('DCV-04: the body carries the 3px kind-color left-border accent', () => {
    // Arrange
    const view = makeDwarfView();

    // Act
    const { container } = render(<DwarfCarriedView view={view} />);

    // Assert — UX: one accent on the body container, never per-row stripes.
    const body = container.querySelector('[data-dwarf-kind]');
    expect(body).not.toBeNull();
    expect((body as HTMLElement).style.borderLeft).toContain('3px');
  });

  it('DCV-05: renders the dwarf home name', () => {
    const view = makeDwarfView({ homeName: 'SmallHouse' });

    render(<DwarfCarriedView view={view} />);

    expect(screen.getByText('Home')).toBeInTheDocument();
    expect(screen.getByText('SmallHouse')).toBeInTheDocument();
  });

    it('DCV-06: renders Homeless for a dwarf without a home', () => {
    const view = makeDwarfView({ homeName: null });

    render(<DwarfCarriedView view={view} />);

    expect(screen.getByText('Homeless')).toBeInTheDocument();
  });

  it('DCV-07: renders the Goal row with the view-model label (CAV-033)', () => {
    // Arrange
    const view = makeDwarfView({ goalLabel: 'Dig Down' });

    // Act
    const { container } = render(<DwarfCarriedView view={view} />);

    // Assert — stable machine-readable hook + the active goal verbatim.
    expect(screen.getByText('Goal')).toBeInTheDocument();
    expect(container.querySelector('[data-goal]')).not.toBeNull();
    expect(container.querySelector('[data-goal]')!.textContent).toBe('GoalDig Down');
  });

  it('DCV-10: wraps a full goal path so the selected view can show every level', () => {
    const view = makeDwarfView({ goalLabel: 'Construction > Hauling > WalkLeft' });

    const { container } = render(<DwarfCarriedView view={view} />);

    const row = container.querySelector('[data-goal]') as HTMLElement;
    const value = row.querySelector('.row__value') as HTMLElement;
    expect(row.style.height).toBe('auto');
    expect(value.textContent).toBe('Construction > Hauling > WalkLeft');
    expect(value.style.whiteSpace).toBe('normal');
  });

  it('DCV-08: renders the Job row with the view-model label (CAV-033)', () => {
    // Arrange
    const view = makeDwarfView({ jobLabel: 'TinyHouse' });

    // Act
    const { container } = render(<DwarfCarriedView view={view} />);

    // Assert
    expect(screen.getByText('Job')).toBeInTheDocument();
    expect(container.querySelector('[data-job]')).not.toBeNull();
    expect(container.querySelector('[data-job]')!.textContent).toBe('JobTinyHouse');
  });

  it('DCV-09: an idle dwarf renders the dim Idle/None states (CAV-033)', () => {
    // Arrange — goal 'Idle' (mapper fallback), job 'None' (null job).
    const view = makeDwarfView({ goalLabel: 'Idle', jobLabel: 'None' });

    // Act
    const { container } = render(<DwarfCarriedView view={view} />);

    // Assert — the explicit fallback states, same honesty rule as
    // Empty-handed/Homeless; the dim register is the Empty-handed styling.
    expect(screen.getByText('Idle')).toBeInTheDocument();
    expect(screen.getByText('None')).toBeInTheDocument();
    expect(container.querySelector('[data-goal]')!.textContent).toBe('GoalIdle');
    expect(container.querySelector('[data-job]')!.textContent).toBe('JobNone');
  });
});
