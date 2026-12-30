import { Vector3 } from 'three';
import { EntityService, MapService, InventoryService, TextureService, JobService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { SmallStorageHouse, TinyHouse } from '_buildings/index';
import { Woodworks, Steelworks } from '_buildings/factories/index';
import { CoalMine } from '_buildings/mines/CoalMine';
import { GetProductionRecipe, ProductionRecipe, PRODUCTION_WAIT_REPOLL_SECONDS } from '_buildings/inventory/ProductionRecipes';
import { OperateProductionGoal } from './OperateProductionGoal';
import { CollectGoodsGoal } from './CollectGoodsGoal';
import { StoreCarriedGoodsGoal } from './StoreCarriedGoodsGoal';
import { DepositGoodsGoal } from './DepositGoodsGoal';
import { WithdrawGoodsGoal } from './WithdrawGoodsGoal';
import { FollowPathGoal } from './FollowPathGoal';
import { IDwarf } from '_dwarfs/index';

// CAV-027 test design suite OPG: the worker cycle phase machine (architecture
// D7/D8). Every test walks the goal through the real leg composites over a
// real MapService.paths double and real InventoryService — the DGG suite
// pattern. Phase order is asserted by the pushed sub-goal types; the bounded
// wait and the process-hold boundary are asserted behaviorally.

function makeDwarf(x: number, y: number): IDwarf {
  return {
    position: new Vector3(x, y, 0),
    carriedItem: null as any,
    carriedCount: 0,
    velocity: new Vector3(),
    speed: new Vector3(1, 1, 1),
    maxSpeed: new Vector3(1, 1, 1),
    direction: new Vector3(1, 0, 0),
    velocityCalculate: new Vector3(),
    rotation: 0,
  } as any;
}

// The Dwarf.Tick integration contract: velocity is applied through the
// dwarf's facing (direction.x is flipped by the TurnGoal legs — a leftward
// walk's velocity must move the dwarf LEFT). Raw velocity integration broke
// when the hauling fix swapped CollectGoodsGoal's return leg to a full
// FollowPathGoal: the facing-dependent completion check of its WalkGoal legs
// can never fire on a raw loop (the DigGoal.test integrate precedent).
function integrateWalk(dwarf: IDwarf, velocity: Vector3): void {
  dwarf.velocity.add(velocity);
  dwarf.position.add(dwarf.velocity.clone().multiply(dwarf.direction).multiply(new Vector3(0.1, 0.1, 0.1)));
}

function setupPathDouble() {
  (MapService as any).Instance = {
    paths: {
      ShortestUnweightedPath: jest.fn((from: Vector3, to: Vector3) => [
        { position: from.clone(), EqualsPosition: (p: Vector3) => p.x === from.x && p.y === from.y },
        { position: to.clone(), EqualsPosition: (p: Vector3) => p.x === to.x && p.y === to.y },
      ]),
    },
  };
}

// The Woodworks at (0,0) is 3 tall × 5 wide, door +1 → the quantized door
// cell is (1, 0) — inside the footprint [0..4]×[0..2].
function makeBuiltWoodworks(): Woodworks {
  const woodworks = new Woodworks(new Vector3(0, 0, 0));
  woodworks.state = 4;
  return woodworks;
}

function recipeOf(woodworks: Woodworks): ProductionRecipe {
  return GetProductionRecipe('Woodworks') as ProductionRecipe;
}

// CAV-031: a fully built Steelworks (the goal never registers its job — the
// goal is constructed directly against the building, the Woodworks pattern).
function makeBuiltSteelworks(): Steelworks {
  const steelworks = new Steelworks(new Vector3(0, 0, 0));
  steelworks.state = 4;
  return steelworks;
}

function steelworksRecipe(): ProductionRecipe {
  return GetProductionRecipe('Steelworks') as ProductionRecipe;
}

// CAV-030: a fully built Coalmine through the real six-stage Build path
// (the TextureService boundary double covers GetMineConstructionTexture and
// GetMineTexture), with its threshold recipe.
function makeBuiltCoalMine(): CoalMine {
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    GetMineConstructionTexture: jest.fn(() => fakeTexture),
    GetMineTexture: jest.fn(() => fakeTexture),
  };
  const mine = new CoalMine(new Vector3(0, 0, 0));
  mine.BuildObject();
  for (let stage = 0; stage < 6; stage++) {
    mine.Build(mine.buildTotal / 6);
  }
  expect(mine.state).toBe(6);
  return mine;
}

describe('OperateProductionGoal (CAV-027 OPG)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
  });

  it('OPG-01: with input room and stock elsewhere, the fetch phase pushes Collect + Deposit legs', () => {
    // Arrange — a built storage holding logs; the Woodworks input is empty.
    const woodworks = makeBuiltWoodworks();
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Log, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act
    goal.Run(0.016);

    // Assert — LIFO stack: Deposit at the door pushed first (runs last),
    // the Collect trip pushed second (runs first).
    expect(goal.subGoals.Size()).toBe(2);
    expect(goal.subGoals.Peek()).toBeInstanceOf(CollectGoodsGoal);
    expect(goal.completed).toBe(false);
  });

  it('OPG-02: with no logs anywhere the goal enters the bounded wait — no legs, no completion', () => {
    // Arrange — nothing holds logs.
    const woodworks = makeBuiltWoodworks();
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act — the wait window is PRODUCTION_WAIT_REPOLL_SECONDS = 2 s.
    goal.Run(0.5);
    goal.Run(0.5);

    // Assert — still holding: no legs pushed, not completed.
    expect(goal.subGoals.Size()).toBe(0);
    expect(goal.completed).toBe(false);

    // The hold ends at the boundary and completes so WhatsNext re-decides.
    goal.Run(1.1);
    expect(goal.completed).toBe(true);
  });

  it('OPG-03: carrying the wrong kind neutralizes hands first (phase 0)', () => {
    // Arrange — the dwarf carries Stone (a fresh assignment mid-other-work).
    const woodworks = makeBuiltWoodworks();
    const dwarf = makeDwarf(7, 7);
    dwarf.carriedItem = ItemIds.Stone;
    dwarf.carriedCount = 2;
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act
    goal.Run(0.016);

    // Assert — exactly one leg: the store trip (phase 0 precedes everything).
    expect(goal.subGoals.Size()).toBe(1);
    expect(goal.subGoals.Peek()).toBeInstanceOf(StoreCarriedGoodsGoal);
  });

  it('OPG-04: a full output with stock inside hauls — Withdraw-at-door + Store legs (phase 1)', () => {
    // Arrange — output saturated with 128 Planks, input holds a log.
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Planks, 128);
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act
    goal.Run(0.016);

    // Assert — LIFO: Store pushed first (runs last), Withdraw at the door
    // pushed second, the walk pushed last (runs first).
    expect(goal.subGoals.Size()).toBe(3);
    expect(goal.completed).toBe(false);
  });

  it('OPG-05: input holds a log and the output fits the yield — the process phase parks at the door', () => {
    // Arrange — 1 input log, empty output.
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act
    goal.Run(0.016);

    // Assert — exactly one leg: the walk to the door cell.
    expect(goal.subGoals.Size()).toBe(1);
    expect(goal.subGoals.Peek()).toBeInstanceOf(FollowPathGoal);
    expect(goal.completed).toBe(false);
  });

  it('OPG-05b: the process hold persists while preconditions hold — no flip, no boundary', () => {
    // Arrange — 1 input log; the dwarf starts at the door cell so the walk
    // drains immediately and the hold engages.
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act — three passes: the walk drains, the hold engages, the hold holds.
    goal.Run(0.1);
    goal.Run(0.1);
    goal.Run(0.1);

    // Assert — parked: no flip (preconditions intact), no boundary (the
    // building's clock has not crossed) — the hold simply continues.
    expect(goal.completed).toBe(false);
    expect((goal as any).holding).toBe(true);
    expect(dwarf.position.x).toBe(1);
    expect(dwarf.position.y).toBe(0);
  });

  it('OPG-13: an unreachable door degrades gracefully — the hold is rejected and the goal completes', () => {
    // Arrange — the path double returns an empty path (the off-grid endpoint
    // behavior; the SleepGoal sleep-in-place precedent): the walk leg drains
    // instantly with the dwarf nowhere near the door.
    (MapService as any).Instance = {
      paths: { ShortestUnweightedPath: jest.fn(() => []) },
    };
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(50, 50);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act — activate (phase 3 pushes the empty walk), then the drain pass.
    goal.Run(0.1);
    goal.Run(0.1);

    // Assert — ShouldHoldAtDoor rejects (not at the door): the goal hands
    // control back to WhatsNext, which re-decides from live stock.
    expect(goal.completed).toBe(true);
    expect((goal as any).holding).toBe(false);
  });

  it('OPG-08b: the deposit fires only at the door cell — a misplaced dwarf holds (TC-D1 position check)', () => {
    // Arrange — the dwarf carries 3 logs but stands AWAY from the target.
    const woodworks = makeBuiltWoodworks();
    const dwarf = makeDwarf(8, 8);
    dwarf.carriedItem = ItemIds.Log;
    dwarf.carriedCount = 3;
    const goal = new DepositGoodsGoal(dwarf, woodworks, ItemIds.Log, new Vector3(1, 0, 0));

    // Act — the action gate elapses with the dwarf misplaced: no deposit.
    goal.Run(0.3);

    // Assert — the position check held the leaf; the goods stay carried.
    expect(goal.completed).toBe(false);
    expect(goal.deposited).toBe(0);
    expect(dwarf.carriedCount).toBe(3);

    // Act — the dwarf arrives (FollowPathGoal has parked him); the next gate
    // tick fires the deposit.
    dwarf.position.set(1, 0, 0);
    goal.Run(0.3);

    // Assert
    expect(goal.completed).toBe(true);
    expect(goal.deposited).toBe(3);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(3);
  });

  it('OPG-05c: the log vanishes mid-walk — the drained walk completes without a hold (TC-W9 handback)', () => {
    // Arrange — phase 3 activates with 1 input log; the dwarf is already at
    // the door cell (the walk leg completes on its first pass).
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act — first Run: activate + drain the trivial walk; then the stock
    // disappears (the building's clock consumed it / a haul withdrew it)
    // before the hold can engage.
    goal.Run(0.1);
    InventoryService.Instance.Remove(woodworks, ItemIds.Log, 1);
    goal.Run(0.1);

    // Assert — ShouldHoldAtDoor rejects at the door without stock (line-205
    // path): no hold, control handed back to WhatsNext.
    expect(goal.completed).toBe(true);
    expect((goal as any).holding).toBe(false);
  });

  it('OPG-06: the fetch trip deposits logs through the kind-gated input slots (integration over real legs)', () => {
    // Arrange — storage holds 6 logs; the dwarf starts ON the storage cell.
    const woodworks = makeBuiltWoodworks();
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Log, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(8, 8);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act — activate, then walk-integrate the returned velocity (the DGG walk
    // contract). Once parked, the building consumes input logs (its Tick);
    // the hold ends at the first boundary (OPG-10's verified path).
    goal.Run(0.1);
    let guard = 0;
    while (!goal.completed && guard < 4000) {
      const velocity = goal.Run(0.1);
      integrateWalk(dwarf, velocity);
      const logs = InventoryService.Instance.Count(woodworks, ItemIds.Log);
      // The parked worker sits inside while the building's Tick processes:
      // the input drains and the output receives the yield — simulated only
      // once the hold is engaged (the CompositeGoal completion propagates one
      // pass after the legs drain; the boundary comparison reads post-drain
      // stock only from the hold's baseline on).
      if ((goal as any).holding === true && logs > 5) {
        InventoryService.Instance.Remove(woodworks, ItemIds.Log, logs - 5);
        InventoryService.Instance.Add(woodworks, ItemIds.Planks, (logs - 5) * 4);
      }
      guard++;
    }

    // Assert — up to 6 logs moved storage → Woodworks input slots (the gate
    // clamps the trip to the input room) via the door-cell deposit; the first
    // log was processed away at the boundary that ends the hold.
    expect(goal.completed).toBe(true);
    expect(InventoryService.Instance.Count(storage, ItemIds.Log)).toBe(0);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(5);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('OPG-07: the haul trip drains full output slots to the nearest storage (integration over real legs)', () => {
    // Arrange — output full (128 Planks), a built storage with capacity; the
    // dwarf starts ON the Woodworks door cell (no walk needed to withdraw).
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Planks, 128);
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act — walk-integrate to completion.
    goal.Run(0.1);
    let guard = 0;
    while (!goal.completed && guard < 4000) {
      const velocity = goal.Run(0.1);
      integrateWalk(dwarf, velocity);
      guard++;
    }

    // Assert — one carry-window trip (6 Planks) sits in the storage; the
    // Woodworks output holds the remaining 122 and keeps needing a haul.
    expect(goal.completed).toBe(true);
    expect(InventoryService.Instance.Count(storage, ItemIds.Planks)).toBe(6);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Planks)).toBe(122);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('OPG-08: DepositGoodsGoal lands carried input through the gate at the door cell', () => {
    // Arrange — a dwarf carrying 3 logs standing on the door cell.
    const woodworks = makeBuiltWoodworks();
    const dwarf = makeDwarf(1, 0);
    dwarf.carriedItem = ItemIds.Log;
    dwarf.carriedCount = 3;
    const goal = new DepositGoodsGoal(dwarf, woodworks, ItemIds.Log, new Vector3(1, 0, 0));

    // Act — the 0.2 s action gate fires on the first qualifying tick.
    goal.Run(0.3);

    // Assert
    expect(goal.completed).toBe(true);
    expect(goal.deposited).toBe(3);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(3);
    expect(dwarf.carriedCount).toBe(0);
    // The texture-surface name rule: a leaf action goal reports 'Idle' — no
    // new dwarf art (the WithdrawGoodsGoal naming precedent).
    expect(goal.GetName()).toBe('Idle');
  });

  it('OPG-09: the TinyHouse precedent — an unbuilt Woodworks rejects the deposit (gate intact)', () => {
    // Arrange — state 0 Woodworks: the built-state gate refuses goods.
    const woodworks = new Woodworks(new Vector3(0, 0, 0));
    const dwarf = makeDwarf(1, 0);
    dwarf.carriedItem = ItemIds.Log;
    dwarf.carriedCount = 3;
    const goal = new DepositGoodsGoal(dwarf, woodworks, ItemIds.Log, new Vector3(1, 0, 0));

    // Act
    goal.Run(0.3);

    // Assert — the goal completes (the call was made) but nothing landed.
    expect(goal.completed).toBe(true);
    expect(goal.deposited).toBe(0);
    expect(InventoryService.Instance.Count(woodworks, ItemIds.Log)).toBe(0);
    expect(dwarf.carriedCount).toBe(3);
  });

  it('OPG-10: the process-hold ends at the log boundary — a consumed log completes the goal (TC-G7)', () => {
    // Arrange — 1 input log; the dwarf starts at the door cell so the walk
    // completes immediately and the hold engages.
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    goal.Run(0.1); // activate + push the walk
    goal.Run(0.1); // walk drains → hold engages (dwarf already at the door)

    // Act — the building consumes the log under the worker's feet.
    InventoryService.Instance.Remove(woodworks, ItemIds.Log, 1);

    // Assert — the next Run reports completion (WhatsNext re-decides).
    goal.Run(0.1);
    expect(goal.completed).toBe(true);
  });

  it('OPG-11: the process-hold breaks when the dwarf leaves the footprint (mid-hold exit)', () => {
    // Arrange — 1 input log; the dwarf holds at the door.
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    goal.Run(0.1);
    goal.Run(0.1);
    expect(goal.completed).toBe(false); // holding

    // Act — the dwarf is displaced off the footprint.
    dwarf.position.set(50, 50, 0);

    // Assert — the hold hands control back to WhatsNext.
    goal.Run(0.1);
    expect(goal.completed).toBe(true);
  });

  it('OPG-12: the TinyHouse empty-woodworks fallthrough is the bounded wait (no stock, no haul)', () => {
    // Arrange — built Woodworks, completely empty, no logs anywhere.
    const woodworks = makeBuiltWoodworks();
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));

    // Act — hold through the window.
    goal.Run(2.1);

    // Assert — completed after the bounded hold (the OPG-02 window end).
    expect(goal.completed).toBe(true);
  });
});
// CAV-030 test design suite OPG-M (G1..G4): the threshold-aware park/hold
// amendment against a real built Coalmine. The one in-scope shared-code
// change (architecture D5): parking inside a below-threshold mine that
// never produces is the stuck-worker bug; the fetch phase builds toward
// the threshold instead. The Woodworks suite above stays green unmodified
// (default threshold 1 = the latch check is trivially satisfied).
describe('OperateProductionGoal mine latch awareness (CAV-030 OPG-M)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
  });

  it('OPG-M1 (G1): a below-threshold mine does NOT get a process park - the dwarf fetches instead', () => {
    // Arrange - built Coalmine holding 8 Logs (below the 21 threshold),
    // logs available at a storage: the mine cannot produce yet.
    const mine = makeBuiltCoalMine();
    InventoryService.Instance.Add(mine, ItemIds.Log, 8);
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Log, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act
    goal.Run(0.016);

    // Assert - the fetch phase (Collect + Deposit legs), never the park.
    expect(mine.productionEngaged).toBe(false);
    expect(goal.subGoals.Size()).toBe(2);
    expect(goal.subGoals.Peek()).toBeInstanceOf(CollectGoodsGoal);
  });

  it('OPG-M2 (G2): no fetchable stock anywhere - the below-threshold mine yields the bounded wait, never a stuck park', () => {
    // Arrange - 8 Logs in the mine, nothing fetchable anywhere.
    const mine = makeBuiltCoalMine();
    InventoryService.Instance.Add(mine, ItemIds.Log, 8);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act - through the repoll window.
    goal.Run(0.5);
    goal.Run(0.5);
    goal.Run(1.1);

    // Assert - the bounded wait completes so WhatsNext re-decides.
    expect(goal.subGoals.Size()).toBe(0);
    expect(goal.completed).toBe(true);
    expect(mine.productionEngaged).toBe(false);
  });

  it('OPG-M3 (G3): the latch engaged - the goal parks at the door like any production building', () => {
    // Arrange - engaged mine (21+ Logs), the dwarf starts at the door cell.
    const mine = makeBuiltCoalMine();
    InventoryService.Instance.Add(mine, ItemIds.Log, 21);
    mine.Tick(0.016);
    expect(mine.productionEngaged).toBe(true);
    const dwarf = makeDwarf(0, 0);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act - activate, drain the trivial walk, then hold passes.
    goal.Run(0.1);
    goal.Run(0.1);
    goal.Run(0.1);

    // Assert - parked: no legs, hold engaged, not completed.
    expect(goal.subGoals.Size()).toBe(0);
    expect((goal as any).holding).toBe(true);
    expect(goal.completed).toBe(false);
    expect(dwarf.position.x).toBe(0);
    expect(dwarf.position.y).toBe(0);
  });

  it('OPG-M4 (G4): the latch disengages mid-hold (input emptied under the worker) - the hold hands back', () => {
    // Arrange - engaged mine; the dwarf holds at the door.
    const mine = makeBuiltCoalMine();
    InventoryService.Instance.Add(mine, ItemIds.Log, 21);
    mine.Tick(0.016);
    const dwarf = makeDwarf(0, 0);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);
    goal.Run(0.1);
    goal.Run(0.1);
    expect((goal as any).holding).toBe(true);

    // Act - the input empties (a haul withdrew the logs / delivery dried up).
    InventoryService.Instance.Remove(mine, ItemIds.Log, 21);
    goal.Run(0.1);

                // Assert - the latch broke the hold: the goal completes (control back to
    // WhatsNext, which re-decides fetch-toward-threshold instead of idling
    // inside). The flag itself intentionally stays set through the handback
    // (the same shape as the OPG-05c log-vanish handback).
        expect(goal.completed).toBe(true);
    expect(goal.subGoals.Size()).toBe(0);
  });
});

// CAV-032 test design suite OPGD - the worker cycle's depletion phases.
// The depleted latch is set directly (its flip semantics live in the
// Mine.test MDEP suite); these tests pin the goal's phase decisions.
describe('OperateProductionGoal mine depletion (CAV-032 OPGD)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
    JobService.Setup();
  });

  it('OPGD-01: a depleted mine hauls its ore out unconditionally - the phase-1 legs push', () => {
    // Arrange - depleted with a full output; empty input (ore is the load).
    const mine = makeBuiltCoalMine();
    mine.depleted = true;
    InventoryService.Instance.Add(mine, ItemIds.Coal, 128);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act
    goal.Run(0.016);

    // Assert - the haul leg stack (store last, withdraw at the door, the
    // walk first): 3 legs pushed. Pop the completed zero-length walk leg
    // (the stack's LIFO top) to inspect the withdrawal beneath it - the
    // item kind is the pin: ore, not fuel.
    expect(goal.subGoals.Size()).toBe(3);
    goal.subGoals.Pop();
    expect(goal.subGoals.Peek()).toBeInstanceOf(WithdrawGoodsGoal);
    expect((goal.subGoals.Peek() as WithdrawGoodsGoal).item).toBe(ItemIds.Coal);
    expect(goal.completed).toBe(false);
  });

  it('OPGD-02: depleted fuel drain - the leftover Logs withdraw as plain goods (phase 1b)', () => {
    // Arrange - depleted, ore already moved out, fuel still in the slot.
    const mine = makeBuiltCoalMine();
    mine.depleted = true;
    InventoryService.Instance.Add(mine, ItemIds.Log, 40);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act
    goal.Run(0.016);

    // Assert - the input kind is no longer reserved for the dead mine
    // (pop the walk leg; inspect the Log withdrawal beneath it).
    expect(goal.subGoals.Size()).toBe(3);
    goal.subGoals.Pop();
    expect((goal.subGoals.Peek() as WithdrawGoodsGoal).item).toBe(ItemIds.Log);
  });

  it('OPGD-03: ore hauls before fuel - the drain order follows the phase priority', () => {
    // Arrange - depleted holding both kinds.
    const mine = makeBuiltCoalMine();
    mine.depleted = true;
    InventoryService.Instance.Add(mine, ItemIds.Coal, 128);
    InventoryService.Instance.Add(mine, ItemIds.Log, 20);
    const dwarf = makeDwarf(7, 7);

    // Act + Assert - the first decision hauls the produced ore (pop the
    // walk leg to inspect the withdrawal beneath it)...
    const oreGoal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);
    oreGoal.Run(0.016);
    oreGoal.subGoals.Pop();
    expect((oreGoal.subGoals.Peek() as WithdrawGoodsGoal).item).toBe(ItemIds.Coal);

    // ...and once the ore is gone, the same cycle turns to the fuel.
    InventoryService.Instance.Remove(mine, ItemIds.Coal, 128);
    const fuelGoal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);
    fuelGoal.Run(0.016);
    fuelGoal.subGoals.Pop();
    expect((fuelGoal.subGoals.Peek() as WithdrawGoodsGoal).item).toBe(ItemIds.Log);
  });

  it('OPGD-04: a drained depleted mine enters the bounded wait - never a stuck state', () => {
    // Arrange - depleted, both slots empty: nothing left to haul or fetch.
    const mine = makeBuiltCoalMine();
    mine.depleted = true;
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act
    goal.Run(0.016);

        // Assert - the repoll window is armed with no legs pushed; completion
    // hands the dwarf back to WhatsNext (which drops the retired job).
    expect(goal.subGoals.Size()).toBe(0);
    expect(goal.completed).toBe(false);
    expect((goal as any).holdSeconds).toBe(PRODUCTION_WAIT_REPOLL_SECONDS);
  });

  it('OPGD-05: a depleted mine never fetches - fetchable stock elsewhere stays untouched', () => {
    // Arrange - depleted and empty; a storage holds Logs.
    const mine = makeBuiltCoalMine();
    mine.depleted = true;
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Log, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act
    goal.Run(0.016);

    // Assert - no Collect/Deposit legs; the bounded wait instead.
    expect(goal.subGoals.Size()).toBe(0);
    expect((goal as any).holdSeconds).toBe(PRODUCTION_WAIT_REPOLL_SECONDS);
  });

  it('OPGD-06: a depleted mine never parks the worker - even 21+ fuel Logs drain, not hold', () => {
    // Arrange - an engaged latch worth of fuel in a depleted mine; the
    // dwarf stands at the door cell where the park would normally hold.
    const mine = makeBuiltCoalMine();
    mine.depleted = true;
    InventoryService.Instance.Add(mine, ItemIds.Log, 21);
    const dwarf = makeDwarf(0, 0);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);

    // Act - the zero-length walk leg completes on the first frame (the
    // dwarf stands ON the door cell) and pops; the Log withdrawal and the
    // store trip remain - fuel drains, no park/hold anywhere: the
    // production clock is off for good.
    goal.Run(0.1);
    goal.Run(0.1);
    goal.Run(0.1);

        // Assert
    expect(goal.subGoals.Size()).toBe(2);
    expect((goal.subGoals.Peek() as WithdrawGoodsGoal).item).toBe(ItemIds.Log);
    expect((goal as any).holding).toBe(false);
  });

  // CAV-034 (coverage repair — the file joins the ratchet for this story):
  // the depleted refusal of IsProductionEngaged through a full boundary
  // handback. The OPGD-05/06 cases enter Activate with depleted=true, so
  // phase-1 mustHaul fires first and the line only runs when a hold was
  // engaged BEFORE the depletion latch: a park at the door with stock, the
  // latch flipping underneath, then the hold's continuation scan hits the
  // disengaged-production break. The line is otherwise unreachable (a
  // fresh decision under depletion never parks), so the harness drives the
  // state directly - the PJ-04/MOP-04 private-state precedent, keeping the
  // line covered by behavior with no istanbul-ignore.
  it('OPGD-07: the hold breaks when the production latch disengages under a parked worker (the depleted refusal path)', () => {
    // Arrange - a threshold mine parked at its door with processable stock:
    // 21+ Logs flip the latch (a mine.Tick engages it before any worker
    // gate - the OPG-M3 arrangement), so the hold engages ON.
    const mine = makeBuiltCoalMine();
    InventoryService.Instance.Add(mine, ItemIds.Log, 21);
    mine.Tick(0.016);
    expect(mine.productionEngaged).toBe(true);
    const dwarf = makeDwarf(0, 0);
    const goal = new OperateProductionGoal(dwarf, mine, mine.recipe as ProductionRecipe);
    goal.Run(0.1);
    goal.Run(0.1);
    expect((goal as any).holding).toBe(true);

    // Act - the depletion latch flips underneath the parked worker (the
    // cap crossing CAV-032 drives on the building side).
    mine.depleted = true;
    goal.Run(0.1);

    // Assert - the continuation scan hits the depleted refusal (line: the
    // IsProductionEngaged early false): the hold hands back to WhatsNext.
    expect(goal.completed).toBe(true);
  });
});

// CAV-031 test design suite OPG-S (D1..D9): the N-input generalization of
// the worker cycle against a real built Steelworks. Phase order is asserted
// by the pushed sub-goal types (the OPG convention); the anti-wedge store
// path and the dual-kind hold boundary are asserted behaviorally. The
// Woodworks suite above stays green unmodified — the normalization path IS
// the as-built single-input behavior (R6).
describe('OperateProductionGoal steelworks dual-input cycle (CAV-031 OPG-S)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
  });

  it('D1: with both inputs short and both kinds in world stock, the fetch pick prefers the carried input kind', () => {
    // Arrange - the dwarf carries Iron (a usable input kind); Coal is short
    // in the building, Iron is short too, both fetchable at a storage.
    const steelworks = makeBuiltSteelworks();
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Iron, 6);
    InventoryService.Instance.Add(storage, ItemIds.Coal, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(7, 7);
    dwarf.carriedItem = ItemIds.Iron;
    dwarf.carriedCount = 2;
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act
    goal.Run(0.016);

    // Assert - "deposit what you hold": the Iron trip runs with the hands
    // full (Collect + Deposit legs, no store-first phase-0 leg).
    expect(goal.subGoals.Size()).toBe(2);
    expect(goal.subGoals.Peek()).toBeInstanceOf(CollectGoodsGoal);
  });

  it('D2: carrying a non-input kind stores first (the Bamboo wedge guard, generalized)', () => {
    // Arrange - a fresh Steelworks assignment with Stone in hand.
    const steelworks = makeBuiltSteelworks();
    const dwarf = makeDwarf(7, 7);
    dwarf.carriedItem = ItemIds.Stone;
    dwarf.carriedCount = 2;
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act
    goal.Run(0.016);

    // Assert - exactly one leg: the store trip (phase 0 precedes everything).
    expect(goal.subGoals.Size()).toBe(1);
    expect(goal.subGoals.Peek()).toBeInstanceOf(StoreCarriedGoodsGoal);
  });

  it('D3: both inputs empty, both kinds fetchable - the pick is the FIRST entry in recipe order (Iron)', () => {
    // Arrange - empty building; a storage holds both kinds.
    const steelworks = makeBuiltSteelworks();
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Iron, 6);
    InventoryService.Instance.Add(storage, ItemIds.Coal, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act
    goal.Run(0.016);

    // Assert - entry 0 (Iron) is short first in recipe order: the Iron trip
    // (Collect leg on top of the LIFO stack).
    expect(goal.subGoals.Size()).toBe(2);
    expect(goal.subGoals.Peek()).toBeInstanceOf(CollectGoodsGoal);
  });

  it('D4: the short-input pick is Coal when only Coal is short (per-entry fill order)', () => {
    // Arrange - Iron already at quantity (3), Coal short; a storage holds Coal.
    const steelworks = makeBuiltSteelworks();
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 3);
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Coal, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act
    goal.Run(0.016);

    // Assert - a fetch trip is pushed (the Coal kind is the only short one;
    // the pick reads per-entry quantity, not "any input stocked").
    expect(goal.subGoals.Size()).toBe(2);
    expect(goal.subGoals.Peek()).toBeInstanceOf(CollectGoodsGoal);
  });

  it('D5: neither entry fetchable and neither at quantity - the bounded wait (idle, never stuck)', () => {
    // Arrange - empty building, no storages at all.
    const steelworks = makeBuiltSteelworks();
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act - through the repoll window.
    goal.Run(0.5);
    goal.Run(0.5);
    goal.Run(1.1);

    // Assert - the bounded wait completes so WhatsNext re-decides.
    expect(goal.subGoals.Size()).toBe(0);
    expect(goal.completed).toBe(true);
  });

  it('D6: every entry at quantity - the process park at the door (the dual-input hold engages)', () => {
    // Arrange - 3 Iron + 2 Coal stocked; the dwarf starts at the door cell.
    const steelworks = makeBuiltSteelworks();
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 3);
    InventoryService.Instance.Add(steelworks, ItemIds.Coal, 2);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act - activate, drain the trivial walk, hold passes.
    goal.Run(0.1);
    goal.Run(0.1);
    goal.Run(0.1);

    // Assert - parked: no legs, hold engaged, not completed.
    expect(goal.subGoals.Size()).toBe(0);
    expect((goal as any).holding).toBe(true);
    expect(goal.completed).toBe(false);
  });

  it('D7: partial stocks (iron only) never park the worker - the fetch continues instead', () => {
    // Arrange - Iron at quantity, Coal missing, no Coal anywhere.
    const steelworks = makeBuiltSteelworks();
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 3);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act - through the repoll window.
    goal.Run(0.5);
    goal.Run(0.5);
    goal.Run(1.1);

    // Assert - no park (the per-entry quantity gate): the bounded wait
    // completes so WhatsNext re-decides when Coal appears.
    expect(goal.subGoals.Size()).toBe(0);
    expect(goal.completed).toBe(true);
    expect((goal as any).holding).toBe(false);
  });

  it('D8: the dual boundary - consuming EITHER kind under the worker ends the hold (R3)', () => {
    // Arrange - the dwarf holds at the door with both entries stocked.
    const steelworks = makeBuiltSteelworks();
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 3);
    InventoryService.Instance.Add(steelworks, ItemIds.Coal, 2);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());
    goal.Run(0.1);
    goal.Run(0.1);
    expect((goal as any).holding).toBe(true);

    // Act - one input kind vanishes under the worker's feet (the building's
    // cycle boundary consumed both; a haul withdrew the iron - either way
    // ANY entry's stock change must end the hold).
    InventoryService.Instance.Remove(steelworks, ItemIds.Coal, 2);

    // Assert - the next Run reports completion (WhatsNext re-decides).
    goal.Run(0.1);
    expect(goal.completed).toBe(true);
  });

  it('D9: the pick wants Coal while Iron fills the hands - the carried iron stores first (R7 anti-wedge)', () => {
    // Arrange - the Iron input slot is saturated (64) so the carried-input
    // branch cannot pick Iron; Coal is short and fetchable.
    const steelworks = makeBuiltSteelworks();
    InventoryService.Instance.Add(steelworks, ItemIds.Iron, 64);
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Coal, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(7, 7);
    dwarf.carriedItem = ItemIds.Iron;
    dwarf.carriedCount = 2;
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act
    goal.Run(0.016);

    // Assert - exactly one leg: the store trip clears the hands; the next
    // decision fetches Coal with free hands (no wedge: Collect never runs
    // with foreign goods in hand).
    expect(goal.subGoals.Size()).toBe(1);
    expect(goal.subGoals.Peek()).toBeInstanceOf(StoreCarriedGoodsGoal);
  });

  it('D10: one full dual-input cycle runs end-to-end over real legs (AC-6 integration)', () => {
    // Arrange - a storage holds both kinds; the dwarf starts ON the storage.
    const steelworks = makeBuiltSteelworks();
    const storage = new SmallStorageHouse(new Vector3(8, 8, 0));
    storage.state = 4;
    InventoryService.Instance.Add(storage, ItemIds.Iron, 6);
    InventoryService.Instance.Add(storage, ItemIds.Coal, 6);
    EntityService.Instance.buildings.push(storage);
    const dwarf = makeDwarf(8, 8);
    const goal = new OperateProductionGoal(dwarf, steelworks, steelworksRecipe());

    // Act - walk-integrate the returned velocity: the pick is the Iron
    // entry (recipe order), one collect trip + door deposit, then the goal
    // completes at the phase boundary (the loop exits on the first
    // completion - the OPG-06 shape; the building's Tick is NOT run).
    goal.Run(0.1);
    let guard = 0;
    while (!goal.completed && guard < 4000) {
      const velocity = goal.Run(0.1);
      integrateWalk(dwarf, velocity);
      guard++;
    }

        // Assert - the full fetch leg ran storage → door through the kind-gated
    // Iron input slots: the carry window (6 Iron) landed, the hands are
    // empty, the storage drained, and Coal is still short (the next goal
    // instance fetches it - one kind per trip, AC-6's haul-out shape).
    expect(goal.completed).toBe(true);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Iron)).toBe(6);
    expect(InventoryService.Instance.Count(steelworks, ItemIds.Coal)).toBe(0);
    expect(InventoryService.Instance.Count(storage, ItemIds.Iron)).toBe(0);
    expect(dwarf.carriedCount).toBe(0);
  });
});

// CAV-034 test design suite OPG-OFF (TC-U23..TC-U25; risk R1): the OFF
// guards — the Activate top guard (no phase legs for an OFF building) and
// the ShouldHoldAtDoor re-park refusal (no NEW park; a hold that BEGAN
// before the toggle still finishes its step because the hold continuation
// check is deliberately flag-free — the wedge design, architecture D3/D4).
describe('OperateProductionGoal OFF guards (CAV-034 OPG-OFF)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    setupPathDouble();
  });

  it('OPG-OFF1 (TC-U23): Activate against an OFF building completes immediately - no legs, no wait window', () => {
    // Arrange - a built Woodworks with processable stock, then OFF.
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 2);
    const dwarf = makeDwarf(7, 7);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));
    woodworks.SetOperational(false);

    // Act - a real activate (goal.Run triggers Activate on the first frame).
    goal.Run(0.016);

    // Assert - the guard completed the goal before any phase decision: no
    // sub-goals pushed, no bounded-wait hold armed (holdSeconds stays 0),
    // completed hands control straight back to WhatsNext (which releases).
    expect(goal.completed).toBe(true);
    expect(goal.subGoals.Size()).toBe(0);
    expect((goal as any).holdSeconds).toBe(0);
  });

  it('OPG-OFF2 (TC-U24): ShouldHoldAtDoor refuses a NEW park while OFF; a hold begun ON continues its step', () => {
    // Arrange - a dwarf holding at the door of an ON building (1 input log).
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));
    goal.Run(0.1); // activate + push the walk
    goal.Run(0.1); // walk drains → the hold engages
    expect((goal as any).holding).toBe(true);

    // Act - the toggle lands MID-HOLD (the hold began before OFF).
    woodworks.SetOperational(false);
    goal.Run(0.1);

    // Assert - the in-flight hold is NOT flag-gated: it keeps running its
    // step (completed stays false; the step completes at its own boundary).
    expect((goal as any).holding).toBe(true);
    expect(goal.completed).toBe(false);

    // Act - the hold ends at its natural boundary (the log is consumed).
    InventoryService.Instance.Remove(woodworks, ItemIds.Log, 1);
    goal.Run(0.1);

    // Assert - the boundary hands back; a NEW park is refused while OFF:
    // a fresh Activate completes immediately instead of parking again.
    expect(goal.completed).toBe(true);
    const freshGoal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));
    freshGoal.Run(0.1);
    expect(freshGoal.completed).toBe(true);
    expect(freshGoal.subGoals.Size()).toBe(0);
  });

  it('OPG-OFF3 (TC-U25): wedge regression - a mid-hold OFF toggle finishes the step at the boundary, never parks forever (R1)', () => {
    // Arrange - the dwarf holds at the door with 1 input log (the park that
    // would wedge under a naive Tick-conjunct design).
    const woodworks = makeBuiltWoodworks();
    InventoryService.Instance.Add(woodworks, ItemIds.Log, 1);
    const dwarf = makeDwarf(1, 0);
    const goal = new OperateProductionGoal(dwarf, woodworks, recipeOf(woodworks));
    goal.Run(0.1);
    goal.Run(0.1);
    expect((goal as any).holding).toBe(true);

    // Act - OFF lands mid-hold; the boundary crosses when the input is
    // consumed (the building's clock was never frozen by the toggle — D3).
    woodworks.SetOperational(false);
    InventoryService.Instance.Remove(woodworks, ItemIds.Log, 1);
    goal.Run(0.1);

    // Assert - the goal completes at the boundary (control back to
    // WhatsNext → release): the dwarf is never parked indefinitely inside
    // the OFF building.
    expect(goal.completed).toBe(true);
  });
});
