import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / InteractionService.test).
import { InteractionService, InventoryService, EntityService, JobService } from '_services/index';
import { SelectableEntity } from '_services/InteractionService';
import SelectionPanel from './SelectionPanel';
import { IBuilding, SlotView, SlotStatus } from '_buildings/index';
import { Woodworks } from '_buildings/factories/Woodworks';
import { CoalMine } from '_buildings/mines/CoalMine';
import { IDwarf } from '_dwarfs/index';
import { ItemIds, DwarfKind } from '_utilities/Enums';
import { ProductionJob, BuildingConstructionJob } from '_jobs/index';
import { GetProductionRecipe } from '_buildings/inventory/ProductionRecipes';
import { Vector3 } from 'three';

// CAV-021 test design suite SPN: the panel root — mount/absence semantics,
// view flip, chrome + a11y attributes. SelectionPanel is the React↔sim
// boundary, so InteractionService is doubled at the singleton boundary (same
// pattern as Mouse.test/World.test); the pure mappings behind the views are
// covered in panelViews.test / panelViews.dom.test.

// An Instance double with a capture-capable listener registry — the hook
// needs RegisterSelectionListener + selectedEntity; Select/Deselect are
// simulated by invoking the captured listeners directly (the service's
// notification policy is pinned by the INT suite).
function setupInteractionDouble(initial: SelectableEntity | null = null) {
  const listeners: Array<(entity: SelectableEntity | null) => void> = [];
  const select = (entity: SelectableEntity | null) => {
    (InteractionService as any).Instance.selectedEntity = entity;
    for (const listener of listeners)
      listener(entity);
  };
  const selectEntity = jest.fn(select);
  (InteractionService as any).Instance = {
    selectedEntity: initial,
    Select: selectEntity,
    RegisterSelectionListener: jest.fn((listener: (entity: SelectableEntity | null) => void) => {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener, 0);
        if (index > -1)
          listeners.splice(index, 1);
      };
    }),
  };
  return {
    listeners,
    select,
    selectEntity,
  };
}

function makeBuilding(slots: SlotView[]): IBuilding {
  return {
    position: new Vector3(0, 0, 0),
    object: {} as any,
    height: 3,
    width: 4,
    name: 'MainHouse',
    door: 1,
    buildProgress: 100,
    state: 4,
    inventory: {} as any,
    GetDoorPosition: () => new Vector3(),
    GetLeftCorner: () => new Vector3(),
    GetRightCorner: () => new Vector3(),
        Build: () => undefined,
    IsBuild: () => true,
    // CAV-043: the double answers the completion question — GetBuildingPanelView
    // calls IsFullyBuilt on every selected building (born-built MainHouse shape).
    IsFullyBuilt: () => true,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IBuilding;
}

function makeDwarf(): IDwarf {
  return {
    position: new Vector3(1, 1, 0),
    object: {} as any,
    height: 1,
    width: 1,
    kind: DwarfKind.RED,
    home: null,
    carriedItem: ItemIds.Stone,
    carriedCount: 3,
    goal: { GetName: () => 'Dig Down' } as any,
    job: { name: 'TinyHouse' } as any,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IDwarf;
}

// GetBuildingPanelView/GetDwarfPanelView read the two seams; double them so
// the SPN suite tests the panel's own bridge/render behavior only.
// CAV-042: the stubs gained the public jobs array (read-only projections
// scan it) and the constructions fallback — additive, no existing assertion
// changes.
function stubSeams(
  dwarfs: IDwarf[] = [],
  targets: { buildings?: IBuilding[]; constructions?: any[]; jobs?: any[] } = {},
) {
  (InventoryService as any).Instance = {
    GetBuildingStock: jest.fn(() => [
      { itemType: ItemIds.Planks, count: 20, status: SlotStatus.Partial },
      { itemType: null, count: 0, status: SlotStatus.Empty },
    ]),
  };
  (EntityService as any).Instance = {
    dwarfs,
    buildings: targets.buildings ?? [],
    constructions: targets.constructions ?? [],
  };
  (JobService as any).Instance = { jobs: targets.jobs ?? [] };
}

describe('SelectionPanel (SPN)', () => {
  afterEach(() => {
    (InteractionService as any).Instance = undefined;
    (InventoryService as any).Instance = undefined;
    (EntityService as any).Instance = undefined;
    (JobService as any).Instance = undefined;
  });

  it('SPN-02: no selection → the panel is absent from the DOM (never display:none)', () => {
    // Arrange
    setupInteractionDouble(null);
    stubSeams();

    // Act
    const { container } = render(<SelectionPanel />);

    // Assert
    expect(container.querySelector('[data-testid="selection-panel"]')).toBeNull();
    expect(document.querySelector('aside')).toBeNull();
  });

  it('SPN-01b: a building selection renders the building view with chrome + a11y', () => {
    // Arrange
    const { select } = setupInteractionDouble(makeBuilding([]));
    stubSeams();

    // Act
    render(<SelectionPanel />);
    act(() => select(makeBuilding([])));

    // Assert — the DOM test contract (UX design): stable hooks + labels.
    const panel = screen.getByTestId('selection-panel');
    expect(panel).toHaveAttribute('data-entity-view', 'building');
    expect(panel).toHaveAttribute('aria-label', 'Selected building inventory');
    expect(screen.getByText('MainHouse')).toBeInTheDocument();
    expect(panel.querySelector('header')).toHaveAttribute('aria-live', 'polite');
  });

  it('SPN-01c: a dwarf selection renders the dwarf view with chrome + a11y', () => {
    // Arrange — the SAME dwarf instance must sit in the registry seam the
    // view maps over (index 0), or the header suffix assertion fails.
    const dwarf = makeDwarf();
    const { select } = setupInteractionDouble(null);
    stubSeams([dwarf]);

    // Act
    render(<SelectionPanel />);
    act(() => select(dwarf));

    // Assert
    const panel = screen.getByTestId('selection-panel');
    expect(panel).toHaveAttribute('data-entity-view', 'dwarf');
    expect(panel).toHaveAttribute('aria-label', 'Selected dwarf');
    expect(screen.getByText('Red Dwarf #1')).toBeInTheDocument();
  });

  it('SPN-03: swapping building → dwarf flips data-entity-view with zero stale slot rows', () => {
    // Arrange
    const { select } = setupInteractionDouble(null);
    stubSeams();

    // Act
    render(<SelectionPanel />);
    act(() => select(makeBuilding([])));
    expect(screen.getByTestId('selection-panel')).toHaveAttribute('data-entity-view', 'building');

    act(() => select(makeDwarf()));

    // Assert — the whole subtree re-rendered; no building rows remain.
    const panel = screen.getByTestId('selection-panel');
    expect(panel).toHaveAttribute('data-entity-view', 'dwarf');
    expect(document.querySelectorAll('[data-slot-index]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-building-state]')).toHaveLength(0);
  });

  it('SPN-02b: deselect hides the panel again (listener-driven absence)', () => {
    // Arrange
    const { select } = setupInteractionDouble(null);
    stubSeams();

    // Act
    render(<SelectionPanel />);
    act(() => select(makeBuilding([])));
    expect(screen.getByTestId('selection-panel')).toBeInTheDocument();
    act(() => select(null));

    // Assert
    expect(screen.queryByTestId('selection-panel')).toBeNull();
  });

  it('SPN-05: a non-building non-dwarf selection renders no panel (defensive)', () => {
    // Arrange — the service only selects buildings/dwarfs (TryInteract
    // deselects on 'other'), so this entity shape must stay unrendered.
    const { select } = setupInteractionDouble(null);
    stubSeams();

    // Act
    render(<SelectionPanel />);
    act(() => select({ position: new Vector3(0, 0, 0) } as unknown as IBuilding));

    // Assert — the fail-safe no-selection policy, not an empty shell.
    expect(screen.queryByTestId('selection-panel')).toBeNull();
  });

  // CAV-034 (SPN-034-01): the panel root's write wiring — the ONE write
  // path added to the display-only CAV-021 contract. A radio change must
  // reach the selected building through the SetBuildingOperational seam
  // (architecture D5), calling the building's setter with the requested
  // state; the panel component itself never touches services.
  it('SPN-034-01: a radio change routes through the seam to the selected building (CAV-034 D5)', () => {
    // Arrange — a REAL building instance as the selection (the flag must
    // land on it, so a plain double will not do), a family member so the
    // Working row renders.
    stubSeams();
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    const setSpy = jest.spyOn(woodworks, 'SetOperational');
    const { select } = setupInteractionDouble(null);

    // Act
    render(<SelectionPanel />);
    act(() => select(woodworks));
    expect(screen.getByTestId('operational-row')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('operational-row').querySelector('input[value="off"]')!);

    // Assert — the setter received false through the seam; the building's
    // flag actually flipped (the whole write path, end to end).
    expect(setSpy).toHaveBeenCalledWith(false);
    expect(woodworks.isOperational).toBe(false);
  });

  // CAV-043: the end-to-end shape — a built mine selected in the live panel
  // shows the mine's OWN completion answer (state 6 → "Built"), not the
  // panel's former state-4 guess.
  it('SPN-09 (CAV-043): a built mine panel shows Built; a mine at state 4 shows Under construction', () => {
    // Arrange — REAL mine instances (the projection calls IsFullyBuilt on
    // the selection; a state-6 mine is the bug's failing shape).
    stubSeams();
    const builtMine = new CoalMine(new Vector3(0, 0, 0));
    builtMine.state = 6;
    const midConstructionMine = new CoalMine(new Vector3(0, 0, 0));
    midConstructionMine.state = 4;
    const { select } = setupInteractionDouble(null);

    // Act + Assert — built: the mine answers true, the row says Built.
    render(<SelectionPanel />);
    act(() => select(builtMine));
    expect(screen.getByText('Built')).toBeInTheDocument();
    act(() => select(midConstructionMine));
    expect(screen.getByText('Under construction')).toBeInTheDocument();
  });

  it('SPN-06: a dwarf selection renders the Goal and Job rows (CAV-033)', () => {
    // Arrange — the double carries goal {GetName: 'Dig Down'} and job
    // {name: 'TinyHouse'}; the live bridge must map and render both rows.
    const dwarf = makeDwarf();
    const { select } = setupInteractionDouble(null);
    stubSeams([dwarf]);

    // Act
    render(<SelectionPanel />);
    act(() => select(dwarf));

    // Assert — CAV-033 rows visible end-to-end through the panel root.
    expect(screen.getByText('Goal')).toBeInTheDocument();
    expect(screen.getByText('Dig Down')).toBeInTheDocument();
    expect(screen.getByText('Job')).toBeInTheDocument();
    expect(screen.getByText('TinyHouse')).toBeInTheDocument();
  });

  it('SPN-07: Job and Home buttons select their associated building', () => {
    const dwarf = makeDwarf();
    const building = makeBuilding([]);
    building.name = 'TinyHouse';
    const home = makeBuilding([]);
    home.name = 'SmallHouse';
    dwarf.job = { name: 'TinyHouse', building } as any;
    dwarf.home = home as any;
    const { select, selectEntity } = setupInteractionDouble(null);
    stubSeams([dwarf]);

    render(<SelectionPanel />);
    act(() => select(dwarf));

    fireEvent.click(screen.getByRole('button', { name: 'Select job TinyHouse' }));
    expect(selectEntity).toHaveBeenLastCalledWith(building);

    act(() => select(dwarf));
    fireEvent.click(screen.getByRole('button', { name: 'Select home SmallHouse' }));
    expect(selectEntity).toHaveBeenLastCalledWith(home);
  });

    it('SPN-08: a job without a building selects its construction marker', () => {
    const dwarf = makeDwarf();
    const job = { name: 'Dig', position: new Vector3(3, 4, 0) };
    const marker = {
      job,
      position: job.position,
      height: 1,
      width: 1,
      object: {},
    };
    dwarf.job = job as any;
    const { select, selectEntity } = setupInteractionDouble(null);
    stubSeams([dwarf], { constructions: [marker] });

    render(<SelectionPanel />);
    act(() => select(dwarf));
    fireEvent.click(screen.getByRole('button', { name: 'Select job Dig' }));

    expect(selectEntity).toHaveBeenLastCalledWith(marker);
    expect(screen.getByTestId('selection-panel')).toHaveAttribute('data-entity-view', 'job');
    expect(screen.getByText('Dig')).toBeInTheDocument();
  });

  // CAV-042 (D9): the write-seam guard — the new read-only projections must
  // not sneak a second write path into the render cycle. The ONLY write the
  // panel may perform is the radio's SetBuildingOperational call (CAV-034).
  it('SPN-042-01 (D9): rendering the workers/goods sections performs no service writes — the seam stays single (AC8)', () => {
    // Arrange — a staffed under-construction site so BOTH new sections mount.
    stubSeams();
    const red = { ...makeDwarf(), kind: DwarfKind.RED } as unknown as IDwarf;
    (EntityService as any).Instance.dwarfs = [red];
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 0;
    const buildJob = new BuildingConstructionJob(woodworks);
    (JobService as any).Instance.jobs = [buildJob];
    const setSpy = jest.spyOn(woodworks, 'SetOperational');
    const { select } = setupInteractionDouble(null);

    // Act — mount, re-derive the view across poll-shaped cycles, flip the
    // radio (the only permitted write), re-derive again.
    render(<SelectionPanel />);
    act(() => select(woodworks));
    act(() => select(woodworks));
    fireEvent.click(screen.getByTestId('operational-row').querySelector('input[value="off"]')!);
    act(() => select(woodworks));

    // Assert — the seam helper fired exactly once (the radio change); goods
    // rows and worker rows rendered without any additional write traffic.
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('construction-goods-row').length).toBeGreaterThan(0);
    expect(screen.getByTestId('workers-row')).toBeInTheDocument();
  });

  // CAV-042 (AC1 + AC8): the end-to-end panel shape for a staffed factory —
  // the view flows through SelectionPanel → GetBuildingPanelView →
  // BuildingInventoryView, refreshed by the poll-driven re-derivation.
  it('SPN-042-02: a staffed factory panel renders its production worker row', () => {
    // Arrange — REAL family instance + REAL production job, the live shape.
    stubSeams();
    const red = { ...makeDwarf(), kind: DwarfKind.RED } as unknown as IDwarf;
    (EntityService as any).Instance.dwarfs = [red];
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    woodworks.state = 4;
    const productionJob = new ProductionJob(woodworks, GetProductionRecipe('Woodworks')!);
    productionJob.AddDwarf(red);
    (JobService as any).Instance.jobs = [productionJob];
    const { select } = setupInteractionDouble(null);

    // Act
    render(<SelectionPanel />);
    act(() => select(woodworks));

    // Assert — the F1 render panel: the Workers row carries the label and
    // the registry-indexed worker label.
    const workerRow = screen.getByTestId('workers-row');
    expect(workerRow.querySelector('.row__label')!.textContent).toBe('Workers');
    expect(workerRow.querySelector('.row__value')!.textContent).toBe('Red Dwarf #1');
  });

  // CAV-042 (AC4 + AC6): the under-construction panel shows goods progress,
  // and the built state drops the section — the poll-tick transition of the
  // F4/F6 render panels, end to end.
  it('SPN-042-03: under-construction panel shows delivered/missing rows; the built state drops the section', () => {
    // Arrange — a fresh Woodworks (state 0) with its real construction job.
    stubSeams();
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    const buildJob = new BuildingConstructionJob(woodworks);
    buildJob.staging.Add(ItemIds.Planks, 12);
    (JobService as any).Instance.jobs = [buildJob];
    const { select } = setupInteractionDouble(null);
    render(<SelectionPanel />);

    // Act + Assert (a) — goods rows live through the panel root.
    act(() => select(woodworks));
    const rows = document.querySelectorAll('[data-testid="construction-goods-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute('data-goods-state')).toBe('missing');
    expect(rows[0].textContent).toContain('12/16');
    expect(rows[0].textContent).toContain('Missing');

    // Act + Assert (b) — completion flips IsFullyBuilt; the next poll tick
    // re-derives the view and the section is gone.
    woodworks.state = 4;
    act(() => select(woodworks));
    expect(document.querySelectorAll('[data-testid="construction-goods-row"]')).toHaveLength(0);
  });
});
