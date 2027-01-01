import React from 'react';
import { act, render } from '@testing-library/react';
import { usePrerequisiteGate, BUILDING_GATE_POLL_MS, PrerequisiteGateState, GatedIcon } from './usePrerequisiteGate';
import { InventoryService, EntityService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import * as goodsConfig from '_buildings/inventory/ConstructionGoodsConfig';

// CAV-017 test design suite 4 (T-UG-01..T-UG-07): the gate bridge hook — the
// useSelection.test harness precedent (minimal Harness component mirroring
// state out on every render; @testing-library/react ^11 has no bundled
// renderHook). Services are doubled at the singleton boundary: the poll
// reads InventoryService.Instance.CountWorldStock through the LIVE Instance
// reference, so re-pointing the double between ticks is exactly how the sim
// moves stock (R3). The per-type requirement memo is module-level and
// session-static (architecture D4); throwaway BuildingFactory instances are
// real objects (test design mocking posture — Three.js is never mocked).
//
// Boot-state board (real ConstructionGoodsConfig values, CAV-041 scaffold
// rate): TinyHouse (2x2, small) needs Bamboo 20 / Stone 4; MediumHouse (2x3,
// bigger) needs Bamboo 30 / Stone 6 / Planks 6; the Bamboo plant resolves to
// [] → free.

function stockDouble(stock: (item: ItemIds) => number): jest.Mock {
  const spy = jest.fn(stock);
  (InventoryService as any).Instance = { CountWorldStock: spy };
  (EntityService as any).Instance = {};
  return spy;
}

function iconOf(state: PrerequisiteGateState, alt: string): GatedIcon | undefined {
  return state.icons.find(icon => icon.alt === alt);
}

describe('usePrerequisiteGate (CAV-017 UG)', () => {
  let latest: PrerequisiteGateState | null = null;
  function Harness(): null {
    latest = usePrerequisiteGate();
    return null;
  }
  function mountHarness() {
    const view = render(<Harness />);
    return { view, state: () => latest as PrerequisiteGateState };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    latest = null;
  });

  afterEach(() => {
    jest.useRealTimers();
    (InventoryService as any).Instance = undefined;
    (EntityService as any).Instance = undefined;
  });

  it('T-UG-01: initial evaluation at mount — met / unmet / free are all derived from live stock', () => {
    // Arrange — Bamboo+Stone+Wood ample → TinyHouse met; Wood absent →
    // MediumHouse unmet; Bamboo (plant) has [] requirements → free.
    stockDouble(item =>
      item === ItemIds.Planks ? 0 : 999);

    // Act
    const { state } = mountHarness();

    // Assert
    expect(iconOf(state(), 'TinyHouse')?.state).toBe('met');
    expect(iconOf(state(), 'MediumHouse')?.state).toBe('unmet');
    expect(iconOf(state(), 'Bamboo')?.state).toBe('free');
    // Rows carry the full requirement set for the tooltip (AC-1).
    expect(iconOf(state(), 'MediumHouse')?.evaluation.rows.map(row => row.itemType))
      .toEqual([ItemIds.Bamboo, ItemIds.Stone, ItemIds.Planks]);
  });

  it('T-UG-02: live enable — seeding stock flips unmet to met within one poll, no remount (AC-4, R3)', () => {
    // Arrange — zero stock at boot.
    stockDouble(() => 0);
    const { state } = mountHarness();
    expect(iconOf(state(), 'TinyHouse')?.state).toBe('unmet');

    // Act — stock arrives (a transfer in / boot goods land); the next tick
    // re-reads through the live Instance reference.
    stockDouble(() => 999);
    act(() => { jest.advanceTimersByTime(BUILDING_GATE_POLL_MS); });

    // Assert
    expect(iconOf(state(), 'TinyHouse')?.state).toBe('met');
  });

  it('T-UG-03: live re-disable — stock draining flips met back to unmet on the next tick (R3)', () => {
    // Arrange — ample boot stock.
    stockDouble(() => 999);
    const { state } = mountHarness();
    expect(iconOf(state(), 'TinyHouse')?.state).toBe('met');

    // Act — the world drains below the TinyHouse needs.
    stockDouble(item => (item === ItemIds.Bamboo ? 2 : 1));
    act(() => { jest.advanceTimersByTime(BUILDING_GATE_POLL_MS); });

    // Assert
    expect(iconOf(state(), 'TinyHouse')?.state).toBe('unmet');
  });

  it('T-UG-04: the per-type requirement memo is session-static — no config re-resolution across polls', () => {
    // Arrange — the module-level memo resolved once at import; the spy sees
    // everything AFTER that point. Three poll ticks must not re-resolve any
    // requirement list (the memo, not per-poll recomputation).
    stockDouble(() => 999);
    const spy = jest.spyOn(goodsConfig, 'GetBuildingGoodsRequirements');
    const { view } = mountHarness();

    // Act
    act(() => { jest.advanceTimersByTime(BUILDING_GATE_POLL_MS * 3); });

    // Assert
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    view.unmount();
  });

  it('T-UG-05: the per-poll stock memo — CountWorldStock once per DISTINCT item per poll (5: Bamboo/Stone/Wood/Steel/Brick)', () => {
    // Arrange
    const spy = stockDouble(() => 999);
    const { view } = mountHarness();

    // Act — one full evaluation after mount.
    (spy as jest.Mock).mockClear();
    act(() => { jest.advanceTimersByTime(BUILDING_GATE_POLL_MS); });

    // Assert — 18 gated types resolve their rows against 5 distinct items
    // total (small tier: Bamboo+Stone; bigger adds Wood; biggest adds Steel;
    // CAV-040's exact overrides add Brick);
    // the memo caps the aggregate scans at one per item per poll.
    expect(spy).toHaveBeenCalledTimes(5);
    view.unmount();
  });

  it('T-UG-06: unmount clears the interval — no post-unmount ticks', () => {
    // Arrange
    stockDouble(() => 999);
    const { view } = mountHarness();
    expect(jest.getTimerCount()).toBe(1);

    // Act
    view.unmount();

    // Assert
    expect(jest.getTimerCount()).toBe(0);
  });

  it('T-UG-07: pre-boot defensive read — no service Instances: zeroed icons, no throw, no timer (R7)', () => {
    // Arrange — Instances deliberately unset (pre-World-boot).
    (InventoryService as any).Instance = undefined;
    (EntityService as any).Instance = undefined;

    // Act
    const { view, state } = mountHarness();
    act(() => { jest.advanceTimersByTime(BUILDING_GATE_POLL_MS * 3); });

    // Assert
    expect(state().icons).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
    view.unmount();
  });
});
