import { Vector3 } from 'three';
import { InventoryService, EntityService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { CraftStairGoal } from './CraftStairGoal';
import { CollectGoodsGoal, ConstructStairGoal, DigStairGoal, FollowPathGoal } from '_goals/index';
import { SmallStorageHouse } from '_buildings/index';
import { RedDwarf } from '_dwarfs/index';

// CAV-023 test design suite CSG: the builder-carried stair supply
// (architecture D7) — full-file suite (first-time coverage for this file).
// The fetch push is conditional (already carrying Bamboo → no trip), the
// material comes from STAIR_TILE_GOODS, the fetch runs FIRST on the LIFO
// stack, and the per-tile Take fires in Terminate.

function makeDwarf(): RedDwarf {
  const dwarf = new RedDwarf(new Vector3(0, 0, 0), null);
  return dwarf;
}

function setupPathDouble() {
  (global as any).MapService = undefined;
}

describe('CraftStairGoal (CAV-023 CSG)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    const paths = {
      ShortestUnweightedPath: jest.fn(() => [
        { position: new Vector3(0, 0, 0), EqualsPosition: () => true },
        { position: new Vector3(2, 2, 0), EqualsPosition: () => true },
      ]),
    };
    (global as any).MapServiceInstance = paths;
    // MapService is imported at module scope by the goal; hand the singleton
    // a paths double at the boundary.
    require('_services/index').MapService.Instance = { paths };
  });

  it('CSG-01: pushes the fetch trip when the builder carries nothing', () => {
    // Arrange
    const dwarf = makeDwarf();
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));

    // Act
    goal.Activate();

    // Assert — LIFO top: the fetch trip (pushed last, runs first); below it
    // the walk to the start, the start scaffold, dig and construct goals.
    const top = goal.subGoals.Peek() as any;
    expect(top).toBeInstanceOf(CollectGoodsGoal);
    expect(top.item).toBe(ItemIds.Bamboo);
    expect(top.qty).toBe(6);
    expect(top.returnTo.x).toBe(2);
    expect(top.returnTo.y).toBe(2);
  });

  it('CSG-02: no fetch trip when the builder already carries Bamboo', () => {
    // Arrange
    const dwarf = makeDwarf();
    dwarf.carriedItem = ItemIds.Bamboo;
    dwarf.carriedCount = 2;
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));

    // Act
    goal.Activate();

    // Assert — the top of the stack is the plain walk (pre-story behavior).
    const top = goal.subGoals.Peek() as any;
    expect(top).not.toBeInstanceOf(CollectGoodsGoal);
    expect(top).toBeInstanceOf(FollowPathGoal);
  });

  it('CSG-03: carrying a different kind still triggers the fetch (kind rule)', () => {
    // Arrange
    const dwarf = makeDwarf();
    dwarf.carriedItem = ItemIds.Stone;
    dwarf.carriedCount = 4;
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));

    // Act
    goal.Activate();

    // Assert
    expect(goal.subGoals.Peek()).toBeInstanceOf(CollectGoodsGoal);
  });

  it('CSG-04: Terminate takes the tile Bamboo through the InventoryService (one-shot consumption)', () => {
    // Arrange — the builder holds exactly one tile's material.
    const dwarf = makeDwarf();
    InventoryService.Instance.Give(dwarf, ItemIds.Bamboo, 1);
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));

    // Act
    goal.Terminate();

    // Assert — the material left the carry; the dwarf is empty (I1).
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('CSG-05: multi-trip shape — each tile goal terminates with one Bamboo taken', () => {
    // Arrange — a long stair: each per-tile goal carries the same condition
    // and consumption; the builder re-fetches between tiles (AC-3).
    const dwarf = makeDwarf();
    InventoryService.Instance.Give(dwarf, ItemIds.Bamboo, 6);
    const goals = [
      new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0)),
      new CraftStairGoal(dwarf, new Vector3(2, 6, 0), new Vector3(2, 2, 0)),
    ];

    // Act + Assert — every tile consumes exactly one Bamboo on termination;
    // two tiles drain two from the carry.
    goals.forEach(goal => goal.Terminate());
    expect(dwarf.carriedCount).toBe(4);
  });

  it('CSG-06: the pre-existing subgoal layout is preserved under the fetch', () => {
    // Arrange
    const dwarf = makeDwarf();
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));

    // Act
    goal.Activate();

    // Assert — drain the stack (LIFO pop = execution order): fetch, walk,
    // start-scaffold, dig, construct — the pre-story goals all still there.
    expect(goal.subGoals.Size()).toBe(5);
    const popped: any[] = [];
    while (goal.subGoals.Size() > 0) {
      popped.push(goal.subGoals.Pop());
    }
    expect(popped[0]).toBeInstanceOf(CollectGoodsGoal);   // runs first
    expect(popped[1]).toBeInstanceOf(FollowPathGoal);     // then the walk
    expect(popped[2]).toBeInstanceOf(ConstructStairGoal); // start-position scaffold
    expect(popped[3]).toBeInstanceOf(DigStairGoal);
    expect(popped[4]).toBeInstanceOf(ConstructStairGoal); // target stair
  });

  it('CSG-07: the start-position scaffold push is conditional on HasStair (pre-existing branch)', () => {
    // Arrange — the stair at the start ALREADY exists: no start scaffold.
    const dwarf = makeDwarf();
    (EntityService as any).Instance.HasStair = jest.fn(() => true);
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));

    // Act
    goal.Activate();

    // Assert — 4 goals (no start-position scaffold), fetch still first.
    expect(goal.subGoals.Size()).toBe(4);
    const popped: any[] = [];
    while (goal.subGoals.Size() > 0) {
      popped.push(goal.subGoals.Pop());
    }
    expect(popped[0]).toBeInstanceOf(CollectGoodsGoal);
    expect(popped[1]).toBeInstanceOf(FollowPathGoal);
    expect(popped[2]).toBeInstanceOf(DigStairGoal);
    expect(popped[3]).toBeInstanceOf(ConstructStairGoal);
  });

  it('CSG-08: a fully-carried builder (Bamboo ≥ 1) never fetches — the branch matrix', () => {
    // Arrange — carrying exactly 1 Bamboo (the boundary) and the stair exists.
    const dwarf = makeDwarf();
    dwarf.carriedItem = ItemIds.Bamboo;
    dwarf.carriedCount = 1;
    (EntityService as any).Instance.HasStair = jest.fn(() => false);
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));

    // Act
    goal.Activate();

    // Assert — no fetch; the boundary `carriedCount < 1` stays false.
    expect(goal.subGoals.Size()).toBe(4);
    expect(goal.subGoals.Peek()).toBeInstanceOf(FollowPathGoal);
  });

  it('CSG-09: Terminate with an empty carry completes without taking (never-throws edge)', () => {
    // Arrange — the builder's carry was drained by the last tile already;
    // Run activates the composite first (the real tick order).
    const dwarf = makeDwarf();
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 2, 0));
    goal.Run(0.016);

    // Act + Assert — Take reports missing; nothing throws.
    expect(() => goal.Terminate()).not.toThrow();
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('CSG-10: a downward stair (start below target) takes the negative direction branch', () => {
    // Arrange — the startPosition BELOW the target: direction −1 (the ctor
    // branch the upward-stair cases never take).
    const dwarf = makeDwarf();
    const goal = new CraftStairGoal(dwarf, new Vector3(2, 5, 0), new Vector3(2, 8, 0));

    // Act + Assert — the ctor computed the downward direction; the fetch
    // condition still fires (empty carry).
    expect(goal.direction).toBe(-1);
    goal.Activate();
    expect(goal.subGoals.Peek()).toBeInstanceOf(CollectGoodsGoal);
  });
});
