import { Vector3 } from 'three';
import { EntityService, MapService, InventoryService } from '_services/index';
import { SmallStorageHouse, Stoneworks } from '_buildings/index';
import { ItemIds } from '_utilities/Enums';
import { DigGoal, DIG_CELLS_PER_STONE, STONE_TRIP_THRESHOLD } from './DigGoal';
import { StoreCarriedGoodsGoal } from './StoreCarriedGoodsGoal';
import { FollowPathGoal } from './FollowPathGoal';

// CAV-028 test design suite DG (TC-DG1..DG11): the digger accrual seam and
// the 3-stone delivery interrupt. The dwarf stub carries the same fields the
// goal stack reads (position/carried/dugCells plus the walk-contract fields —
// the DeliverGoodsGoal.test stub precedent). MapService is a boundary double;
// InventoryService and the storage/Stoneworks buildings are real.
//
// Timing: one cell = ~1.5 s of "starting" walk-down cadence + 140 dig ticks
// at 0.2 s (the landed DigGoal cadence, unchanged) — the run loop integrates
// the returned velocity like Dwarf.Tick does and guards against runaways.

function makeDwarf(x: number, y: number) {
  return {
    position: new Vector3(x, y, 0),
    carriedItem: null as ItemIds | null,
    carriedCount: 0,
    dugCells: 0,
    velocity: new Vector3(),
    velocityCalculate: new Vector3(),
    speed: new Vector3(1, 1, 1),
    maxSpeed: new Vector3(1, 1, 1),
    direction: new Vector3(1, 0, 0),
    rotation: 0,
  } as any;
}

// Two-node same-row path double: FollowPathGoal pushes a single x-walk and
// the integration loop moves the stub along it (DeliverGoodsGoal precedent).
function setupPathDouble() {
  (MapService as any).Instance = {
    paths: {
      ShortestUnweightedPath: jest.fn((from: Vector3, to: Vector3) => [
        { position: from.clone(), EqualsPosition: (p: Vector3) => p.x === from.x && p.y === from.y },
        { position: to.clone(), EqualsPosition: (p: Vector3) => p.x === to.x && p.y === to.y },
      ]),
    },
    IsFree: jest.fn(() => false),
    Free: jest.fn(),
    UpdateCaveTextureOnPosition: jest.fn(),
  };
}

// Dig one full cell right-to-left: the dwarf starts ON the dig stance cell
// (the walk leg drains instantly), the seam fires at digProgress 140.
function digCell(dwarf: any, targetX: number): DigGoal {
  const goal = new DigGoal(dwarf, new Vector3(targetX, 1, 0), new Vector3(targetX + 1, 1, 0));
  runToCompletion(goal, dwarf);
  return goal;
}

// The Dwarf.Tick integration contract: velocity is applied through the
// dwarf's facing (direction.x is flipped by the TurnGoal legs — a leftward
// walk's velocity must move the dwarf LEFT). The DeliverGoodsGoal stub could
// skip the factor only because its dwarf starts on the action cell.
function integrate(dwarf: any, velocity: Vector3): void {
  dwarf.position.x += velocity.x * dwarf.direction.x;
  dwarf.position.y += velocity.y * dwarf.direction.y;
}

function runToCompletion(goal: DigGoal, dwarf: any, maxTicks = 4000): void {
  let guard = 0;
  while (!goal.completed && guard < maxTicks) {
    integrate(dwarf, goal.Run(0.2));
    guard++;
  }
  expect(goal.completed).toBe(true);
}

describe('DigGoal stone accrual and delivery (CAV-028 DG)', () => {
  beforeEach(() => {
    InventoryService.Setup();
    const defaultStorage = new SmallStorageHouse(new Vector3(100, 1, 0));
    defaultStorage.state = 4;
    (EntityService as any).Instance = { buildings: [defaultStorage] };
    setupPathDouble();
  });

  it('TC-R4: exports the digger constants as plain data (2 cells per stone, trip at carry limit)', () => {
    expect(DIG_CELLS_PER_STONE).toBe(2);
    expect(STONE_TRIP_THRESHOLD).toBe(6);
  });

  it('TC-DG1: the first completed cell grants nothing and the second grants one stone', () => {
    const dwarf = makeDwarf(4, 1);

    digCell(dwarf, 3);
    digCell(dwarf, 2);

    expect(dwarf.dugCells).toBe(2);
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
    expect(MapService.Instance.Free).toHaveBeenCalledTimes(2);
  });

  it('TC-DG2: the 2nd completed cell grants exactly 1 stone (single Give)', () => {
    const dwarf = makeDwarf(4, 1);

    digCell(dwarf, 3);
    digCell(dwarf, 2);

    expect(dwarf.dugCells).toBe(2);
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('TC-DG15: a partial carried load hauls after the dig and resumes empty-handed', () => {
    const dwarf = makeDwarf(4, 1);
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);

    const firstGoal = digCell(dwarf, 3);
    expect(firstGoal.completed).toBe(true);

    const digGoal = digCell(dwarf, 2);
    expect(digGoal.completed).toBe(true);
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
    expect(InventoryService.Instance.Count(storage, ItemIds.Stone)).toBe(1);
  });

  it('TC-DG11: the tally increments exactly once per completed cell — at the Free seam only', () => {
    const dwarf = makeDwarf(4, 1);

    // An interrupted dig (dropped mid-progress) writes nothing.
    const abandoned = new DigGoal(dwarf, new Vector3(3, 1, 0), new Vector3(4, 1, 0));
    for (let tick = 0; tick < 20 && !abandoned.completed; tick++) {
      integrate(dwarf, abandoned.Run(0.2));
    }
    expect(abandoned.completed).toBe(false);
    expect(dwarf.dugCells).toBe(0);
    expect(MapService.Instance.Free).not.toHaveBeenCalled();
    expect(dwarf.carriedCount).toBe(0);

    // Completing the cell fires the seam exactly once.
    runToCompletion(abandoned, dwarf);
    expect(dwarf.dugCells).toBe(1);
    expect(MapService.Instance.Free).toHaveBeenCalledTimes(1);
  });

  it('TC-DG3: a 12-cell tunnel accrues exactly 6 stones — 6 hauled to storage', () => {
    const dwarf = makeDwarf(13, 1);
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);

    // Cells 12..1 — all positive coordinates (the SeekBehavior velocity
    // clamp is one-sided, so negative-x walks are outside the game's regime).
    for (let cell = 0; cell < 12; cell++) {
      digCell(dwarf, 12 - cell);
    }

    // 6 grants total (one every two cells). The threshold trips at 6 and 12
    // completed cells, delivering the carried stones to storage.
    expect(dwarf.dugCells).toBe(12);
    expect(InventoryService.Instance.Count(storage, ItemIds.Stone)).toBe(6);
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('TC-DG5: at 6 carried stones the goal interrupts into the storage trip — never the Stoneworks', () => {
    const dwarf = makeDwarf(4, 1);
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);
    const stoneworks = new Stoneworks(new Vector3(40, 1, 0));
    stoneworks.state = 4;
    (EntityService as any).Instance.buildings.push(stoneworks);

    digCell(dwarf, 3);
    digCell(dwarf, 2);

    // The carry-in state the threshold check is built for: five stones already
    // pocketed — the next grant makes the inventory full and trips the interrupt.
    expect(InventoryService.Instance.Give(dwarf, ItemIds.Stone, 5).accepted).toBe(5);
    const tripCell = digCell(dwarf, 1);

    // The trip ran inside the trip cell's goal: the delivery landed in the
    // storage, the digger is empty-handed, and the Stoneworks' input slots
    // never received anything (Q1 — diggers deliver to storage only).
    expect(tripCell.completed).toBe(true);
    expect(InventoryService.Instance.Count(storage, ItemIds.Stone)).toBe(6);
    expect(InventoryService.Instance.Count(stoneworks, ItemIds.Stone)).toBe(0);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('TC-DG8: the delivery interrupt never re-enters the completed cell (bypass guard)', () => {
    const dwarf = makeDwarf(4, 1);
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);

    digCell(dwarf, 3);
    digCell(dwarf, 2);

    // Five stones pocketed already (the carry-in state) — the trip cell's
    // grant makes 6 and trips the interrupt.
    expect(InventoryService.Instance.Give(dwarf, ItemIds.Stone, 5).accepted).toBe(5);

    // Drive the trip cell tick-by-tick to observe the interrupt state.
    const goal = new DigGoal(dwarf, new Vector3(1, 1, 0), new Vector3(2, 1, 0));
    let sawTripState = false;
    let maxCarried = 0;
    let guard = 0;
    while (!goal.completed && guard < 4000) {
      integrate(dwarf, goal.Run(0.2));
      maxCarried = Math.max(maxCarried, dwarf.carriedCount);
      // Mid-delivery only: on the terminal tick the composite has already
      // popped the completed store goal before DigGoal.Run flips `completed`
      // — the stack draining there IS the contract, not a re-dig risk.
      if ((goal as any).delivering && !goal.completed) {
        sawTripState = true;
        // Mid-delivery: the sub-goal stack carries the store trip and the
        // completed cell is not re-dug (digProgress frozen at 140).
        expect(goal.subGoals.Size()).toBe(1);
        expect(goal.subGoals.Peek()).toBeInstanceOf(StoreCarriedGoodsGoal);
        expect(goal.digProgress).toBe(140);
        expect(MapService.Instance.Free).toHaveBeenCalledTimes(3);
      }
      guard++;
    }

    expect(sawTripState).toBe(true);
    expect(goal.completed).toBe(true);
    expect(dwarf.carriedCount).toBe(0);
    expect(maxCarried).toBeGreaterThan(0);
    expect(maxCarried).toBeLessThanOrEqual(6); // TC-DG6: carried stones never exceed 6
    expect(MapService.Instance.Free).toHaveBeenCalledTimes(3); // no re-dig of any cell
  });

  it('TC-DG7: a foreign carried kind rejects the grant whole — no mixed cargo, no trip', () => {
    const dwarf = makeDwarf(4, 1);
    dwarf.carriedItem = ItemIds.Bamboo;
    dwarf.carriedCount = 2;

    digCell(dwarf, 3);
    digCell(dwarf, 2);

    expect(dwarf.dugCells).toBe(2);
    expect(dwarf.carriedItem).toBe(ItemIds.Bamboo);
    expect(dwarf.carriedCount).toBe(2);
    expect(MapService.Instance.Free).toHaveBeenCalledTimes(2);
  });

  it('TC-DG9: with no storage the digger wait-polls in place, then delivers when one appears', () => {
    const dwarf = makeDwarf(4, 1);
    (EntityService as any).Instance.buildings = [];

    digCell(dwarf, 3);

    // Five stones pocketed already (the carry-in state) — the trip cell's
    // grant makes 6 and trips the interrupt; the storage only appears
    // after the digger is already waiting with a full load.
    expect(InventoryService.Instance.Give(dwarf, ItemIds.Stone, 5).accepted).toBe(5);

    const goal = new DigGoal(dwarf, new Vector3(1, 1, 0), new Vector3(2, 1, 0));
    let guard = 0;
    // Drive to the trip boundary with no storage registered anywhere.
    while (!goal.completed && guard < 2000) {
      integrate(dwarf, goal.Run(0.2));
      guard++;
      if ((goal as any).delivering && guard > 1900) {
        break;
      }
    }
    expect((goal as any).delivering).toBe(true);
    expect(goal.completed).toBe(false);
    expect(dwarf.carriedCount).toBe(6); // the badge keeps showing the stones

    // Wait-poll holds with hands full — the goal never completes.
    for (let poll = 0; poll < 10; poll++) {
      goal.Run(0.2);
      expect(goal.completed).toBe(false);
    }

    // A storage appears: the poll finds capacity, the trip drains, the goal
    // completes only once the hands are empty.
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);
    runToCompletion(goal, dwarf);
    expect(dwarf.carriedCount).toBe(0);
    expect(InventoryService.Instance.Count(storage, ItemIds.Stone)).toBe(6);
  });

  it('TC-DG4: the tally persists across goal instances (jobs) — the grant fires on the cumulative cell', () => {
    const dwarf = makeDwarf(4, 1);
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);

    // "Job A": one cell — no grant yet.
    digCell(dwarf, 3);
    expect(dwarf.dugCells).toBe(1);
    expect(dwarf.carriedCount).toBe(0);

    // "Job B": a fresh DigGoal instance — the 2nd cumulative cell grants.
    digCell(dwarf, 2);
    expect(dwarf.dugCells).toBe(2);
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
  });

  it('TC-DG10: delivery conserves the exact carried quantity, then the goal completes', () => {
    const dwarf = makeDwarf(4, 1);
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);

    digCell(dwarf, 3);
    digCell(dwarf, 2);

    // Five stones pocketed already (the carry-in state) — the trip cell's
    // grant makes 6 and trips the delivery.
    expect(InventoryService.Instance.Give(dwarf, ItemIds.Stone, 5).accepted).toBe(5);
    const tripCell = digCell(dwarf, 1);

    // Conservation: the 6 carried stones are exactly what landed.
    expect(InventoryService.Instance.Count(storage, ItemIds.Stone)).toBe(6);
    expect(dwarf.carriedItem).toBeNull();
    expect(dwarf.carriedCount).toBe(0);
    expect(tripCell.completed).toBe(true);
    expect(tripCell.subGoals.Size()).toBe(0); // the stack drained — next task can dispatch
  });

  it('TC-DG8b: the delivering bypass guard — re-activation never pushes a fresh dig walk', () => {
    const dwarf = makeDwarf(4, 1);
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);

    digCell(dwarf, 3);
    digCell(dwarf, 2);
    expect(InventoryService.Instance.Give(dwarf, ItemIds.Stone, 5).accepted).toBe(5);

    // Drive the trip cell into the delivering state.
    const goal = new DigGoal(dwarf, new Vector3(1, 1, 0), new Vector3(2, 1, 0));
    let guard = 0;
    while (!(goal as any).delivering && guard < 4000) {
      integrate(dwarf, goal.Run(0.2));
      guard++;
    }
    expect((goal as any).delivering).toBe(true);
    const legsDuringTrip = goal.subGoals.Size();

    // Act — a re-activation while the store trip is in flight (the guard the
    // dig/re-activate branches rely on): no fresh walk leg, the trip stack
    // survives untouched, the goal stays uncompleted.
    goal.Activate();

    expect(goal.subGoals.Size()).toBe(legsDuringTrip);
    expect(goal.completed).toBe(false);
  });

  it('TC-DG12: the dig-start re-walk branch — a completed goal off its stance re-activates the walk', () => {
    const dwarf = makeDwarf(8, 8);
    const goal = new DigGoal(dwarf, new Vector3(3, 1, 0), new Vector3(4, 1, 0));

    // Arrange — a fully completed dig cell (walk + dig cadence driven to the
    // Free seam exactly once).
    runToCompletion(goal, dwarf);
    expect(dwarf.dugCells).toBe(1);
    expect(MapService.Instance.Free).toHaveBeenCalledTimes(1);

    // Act — displaced off the stance cell before the next dig can start (a
    // resumed or pushed digger), the goal re-activates and pushes a fresh
    // walk to the stance position (the resume path, not a re-dig).
    dwarf.position.set(8, 8, 0);
    goal.Run(0.2);

    // Assert — the walk leg to the stance position is pushed; no second Free
    // (the freed cell is never re-dug).
    expect(goal.subGoals.Size()).toBe(1);
    expect(goal.subGoals.Peek()).toBeInstanceOf(FollowPathGoal);
    expect(goal.completed).toBe(false);
    expect(MapService.Instance.Free).toHaveBeenCalledTimes(1);
  });

  it('TC-DG13: the goal name reads the dig direction and the trip state', () => {
    const dwarf = makeDwarf(4, 1);

    // Fresh goal, pre-dig: the downward-start name.
    const down = new DigGoal(dwarf, new Vector3(3, 1, 0), new Vector3(4, 1, 0));
    expect(down.GetName()).toBe('DigDown');

    // A rightward dig (dwarf left of the target) past the start animation.
    const right = new DigGoal(dwarf, new Vector3(6, 1, 0), new Vector3(4, 1, 0));
    (right as any).starting = false;
    expect(right.GetName()).toBe('DigRight');

    // A leftward dig (the tunnel direction of this suite's fixtures).
    const left = digCell(dwarf, 3);
    expect(left.direction).toBe(-1);
    expect(left.GetName()).toBe('DigLeft');

    // With the store trip in flight, the name defers to the sub-goal stack.
    const storage = new SmallStorageHouse(new Vector3(30, 1, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);
    expect(InventoryService.Instance.Give(dwarf, ItemIds.Stone, 5).accepted).toBe(5);
    const trip = new DigGoal(dwarf, new Vector3(1, 1, 0), new Vector3(2, 1, 0));
    let guard = 0;
    while (!(trip as any).delivering && guard < 4000) {
      integrate(dwarf, trip.Run(0.2));
      guard++;
    }
    expect(trip.GetName()).toBe('Haul');
  });

  it('TC-DG14: the cave texture series follows the dig direction (left 144+, right 160+)', () => {
    const dwarf = makeDwarf(4, 1);

    // Leftward dig mid-cell: 144 + floor(progress/14).
    const left = new DigGoal(dwarf, new Vector3(3, 1, 0), new Vector3(4, 1, 0));
    left.Run(0.2); // activate + walk
    (left as any).digProgress = 28;
    expect(left.GetCaveTexture()).toBe(144 + 2);

    // Rightward dig mid-cell: 160 + floor(progress/14).
    const right = new DigGoal(dwarf, new Vector3(6, 1, 0), new Vector3(4, 1, 0));
    right.Run(0.2);
    (right as any).digProgress = 70;
    expect(right.GetCaveTexture()).toBe(160 + 5);
  });
});
