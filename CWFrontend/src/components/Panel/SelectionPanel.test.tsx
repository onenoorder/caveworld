import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
// Import order matters: entering the buildings -> services -> factories ->
// houses cycle from the services side first is the established convention
// (InventoryService.test / InteractionService.test).
import { InteractionService, InventoryService, EntityService } from '_services/index';
import SelectionPanel from './SelectionPanel';
import { IBuilding, SlotView, SlotStatus } from '_buildings/index';
import { Woodworks } from '_buildings/factories/Woodworks';
import { IDwarf } from '_dwarfs/index';
import { ItemIds, DwarfKind } from '_utilities/Enums';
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
function setupInteractionDouble(initial: IBuilding | IDwarf | null = null) {
  const listeners: Array<(entity: IBuilding | IDwarf | null) => void> = [];
  (InteractionService as any).Instance = {
    selectedEntity: initial,
    RegisterSelectionListener: jest.fn((listener: (entity: IBuilding | IDwarf | null) => void) => {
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
    select: (entity: IBuilding | IDwarf | null) => {
      (InteractionService as any).Instance.selectedEntity = entity;
      for (const listener of listeners)
        listener(entity);
    },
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
    carriedItem: ItemIds.Stone,
    carriedCount: 3,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IDwarf;
}

// GetBuildingPanelView/GetDwarfPanelView read the two seams; double them so
// the SPN suite tests the panel's own bridge/render behavior only.
function stubSeams(dwarfs: IDwarf[] = []) {
  (InventoryService as any).Instance = {
    GetBuildingStock: jest.fn(() => [
      { itemType: ItemIds.Planks, count: 20, status: SlotStatus.Partial },
      { itemType: null, count: 0, status: SlotStatus.Empty },
    ]),
  };
  (EntityService as any).Instance = { dwarfs };
}

describe('SelectionPanel (SPN)', () => {
  afterEach(() => {
    (InteractionService as any).Instance = undefined;
    (InventoryService as any).Instance = undefined;
    (EntityService as any).Instance = undefined;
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
});
