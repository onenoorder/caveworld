import React from 'react';
import { act, render } from '@testing-library/react';
import { useSelection, SELECTION_POLL_MS, SelectionState } from './useSelection';
import { InteractionService } from '_services/index';
import { IBuilding } from '_buildings/index';
import { Vector3 } from 'three';

// CAV-021 test design suite USN: the bridge hook — event-driven swaps,
// selection-gated poll, cleanup. InteractionService is doubled at the
// singleton boundary; the hook must stay agnostic of entity internals.
//
// @testing-library/react ^11 predates a bundled renderHook (and the separate
// react-hooks package is not a dependency), so the hook is exercised through
// a minimal harness component that mirrors the state out on every render —
// the same render→assert loop renderHook implements.

// Instance double with a real listener registry + controllable selectedEntity
// (what the poll reads) — the same capture pattern the SPN suite uses.
function setupInteractionDouble(initial: IBuilding | null = null) {
  const listeners: Array<(entity: IBuilding | null) => void> = [];
  const registerSpy = jest.fn((listener: (entity: IBuilding | null) => void) => {
    listeners.push(listener);
    return () => {
      const index = listeners.indexOf(listener, 0);
      if (index > -1)
        listeners.splice(index, 1);
    };
  });
  (InteractionService as any).Instance = {
    selectedEntity: initial,
    RegisterSelectionListener: registerSpy,
  };
  return {
    registerSpy,
    listeners,
    setServiceEntity: (entity: IBuilding | null) => {
      (InteractionService as any).Instance.selectedEntity = entity;
    },
    emit: (entity: IBuilding | null) => {
      (InteractionService as any).Instance.selectedEntity = entity;
      for (const listener of listeners)
        listener(entity);
    },
  };
}

function makeBuilding(): IBuilding {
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

describe('useSelection (USN)', () => {
  // The harness captures the hook's latest state; render mounts the effect,
  // unmount runs the cleanup — exactly the lifecycle renderHook drives.
  let latest: SelectionState | null = null;
  function Harness(): null {
    latest = useSelection();
    return null;
  }
  function mountHarness() {
    const view = render(<Harness />);
    return { view, state: () => latest as SelectionState };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    latest = null;
  });

  afterEach(() => {
    jest.useRealTimers();
    (InteractionService as any).Instance = undefined;
  });

  it('USN-01: a selection event swaps the exposed entity', () => {
    // Arrange
    const double = setupInteractionDouble(null);
    const building = makeBuilding();
    const { state } = mountHarness();
    expect(state().entity).toBeNull();

    // Act
    act(() => double.emit(building));

    // Assert
    expect(state().entity).toBe(building);
    expect(double.registerSpy).toHaveBeenCalledTimes(1);
  });

  it('USN-02: a deselect event clears the exposed entity', () => {
    // Arrange
    const double = setupInteractionDouble(makeBuilding());
    const { state } = mountHarness();

    // Act
    act(() => double.emit(null));

    // Assert
    expect(state().entity).toBeNull();
  });

  it('USN-03: the 100ms poll re-derives the entity without any selection event', () => {
    // Arrange — selection exists; the service reference changes upstream
    // (e.g. stock mutated on the same entity through the simulation).
    const double = setupInteractionDouble(makeBuilding());
    const next = makeBuilding();
    const { state } = mountHarness();
    expect(state().entity).not.toBe(next);

    // Act
    double.setServiceEntity(next);
    act(() => jest.advanceTimersByTime(SELECTION_POLL_MS));

    // Assert — the poll follows the service (single source of truth).
    expect(state().entity).toBe(next);
  });

  it('USN-04: no selection → no interval is ever created', () => {
    // Arrange
    const double = setupInteractionDouble(null);
    const { view } = mountHarness();

    // Act
    act(() => jest.advanceTimersByTime(SELECTION_POLL_MS * 5));

    // Assert — the hook subscribed (swap latency contract) but never polled.
    expect(double.registerSpy).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
    view.unmount();
  });

  it('USN-04b: the poll starts with the selection event and stops with deselect', () => {
    // Arrange
    const double = setupInteractionDouble(null);
    const { state, view } = mountHarness();

    // Act — select: the poll spins up.
    act(() => double.emit(makeBuilding()));
    expect(jest.getTimerCount()).toBe(1);

    // Act — deselect: the poll stops with it.
    act(() => double.emit(null));
    expect(jest.getTimerCount()).toBe(0);

    // Assert — and the poll is re-armed by the next selection.
    act(() => double.emit(makeBuilding()));
    expect(jest.getTimerCount()).toBe(1);
    expect(state().entity).not.toBeNull();
    view.unmount();
  });

  it('USN-06: the poll follows the service to null when another path deselects', () => {
    // Arrange — the service deselected without notifying (defensive: the hook
    // still converges on the service as the source of truth).
    const double = setupInteractionDouble(makeBuilding());
    const { state, view } = mountHarness();
    expect(state().entity).not.toBeNull();

    // Act
    double.setServiceEntity(null);
    act(() => jest.advanceTimersByTime(SELECTION_POLL_MS));

    // Assert
    expect(state().entity).toBeNull();
    view.unmount();
  });

  it('USN-05: unmount unsubscribes and clears the poll (no leak)', () => {
    // Arrange
    const double = setupInteractionDouble(makeBuilding());
    const { view } = mountHarness();
    expect(jest.getTimerCount()).toBe(1);

    // Act
    view.unmount();

    // Assert
    expect(jest.getTimerCount()).toBe(0);
    act(() => double.emit(makeBuilding()));
    expect(double.listeners).toHaveLength(0);
  });

  it('USN-08: the pre-boot path (no Instance) reads null and never subscribes', () => {
    // Arrange — Instance deliberately unset.
    (InteractionService as any).Instance = undefined;

    // Act
    const { view } = mountHarness();
    act(() => jest.advanceTimersByTime(SELECTION_POLL_MS * 3));

    // Assert — reads null, registers nothing, creates no timer.
    expect(latest && latest.entity).toBeNull();
    expect(InteractionService.Instance).toBeUndefined();
    expect(jest.getTimerCount()).toBe(0);
    view.unmount();
  });
});
