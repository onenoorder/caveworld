import { Vector3 } from 'three';
import { GraphNode } from '_utilities/index';
import { SleepGoal, FollowPathGoal } from '_goals/index';
import { MapService, TextureService } from '_services/index';
import { RedDwarf } from '_dwarfs/index';
import { MainHouse } from '_houses/index';
import { SLEEP_INTERVAL } from '_dwarfs/index';
import { IDwarf } from '_dwarfs/index';

// CAV-026 test design suite SG (SG-01..SG-06): the two-phase sleep composite
// (architecture D4/D7) — FollowPathGoal walk to the home door cell, a timed
// in-place hold, then Wake + completion. The MapService boundary is doubled
// with a controlled paths graph (R6); the house is a real completed MainHouse
// (fractional door offset +1.5 — the suite also pins the door-cell flooring);
// real Three.js Vector3/GraphNode, real Dwarf instances. Time is delta-driven
// through Run() — no clock mocks (strategy mocking rules).

function node(x: number, y: number): GraphNode {
  return new GraphNode(new Vector3(x, y, 0));
}

function setupMapDouble(path: GraphNode[]) {
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
    GetDwarfTexture: jest.fn(() => fakeTexture),
  } as any;
  (MapService as any).Instance = {
    paths: { ShortestUnweightedPath: jest.fn(() => path) },
  } as any;
}

// MainHouse at (3,2): door offset +1.5 → GetDoorPosition() (4.5, 2) → the
// path target cell (4, 2). A dwarf at (4,2) is already home; one at (1,2)
// is away (its path is stubbed either way — units never run the real graph).
function makeHomedDwarf(atX: number): { dwarf: RedDwarf; goal: SleepGoal } {
  const dwarf = new RedDwarf(new Vector3(atX, 2, 0), new MainHouse(new Vector3(3, 2, 0)));
  return { dwarf, goal: new SleepGoal(dwarf) };
}

describe('SleepGoal sleep cycle (CAV-026 SG)', () => {
  beforeEach(() => setupMapDouble([]));

  it('SG-01: Activate pushes a FollowPathGoal walk to the floored home-door cell (AC 3)', () => {
    // Arrange — dwarf away from home; a two-cell path from the paths double.
    const path = [node(1, 2), node(4, 2)];
    setupMapDouble(path);
    const { dwarf, goal } = makeHomedDwarf(1);

    // Act — first Run activates the composite.
    goal.Run(0.016);

    // Assert — a FollowPathGoal sits on the stack, built from the dwarf's
    // floored cell to the floored door cell (4.5 → 4: the path graph holds
    // integer cells only).
    expect(goal.subGoals.Size()).toBe(1);
    const walk = goal.subGoals.Peek() as any;
    expect(walk).toBeInstanceOf(FollowPathGoal);
    expect((MapService as any).Instance.paths.ShortestUnweightedPath).toHaveBeenCalledTimes(1);
    const [from, to] = (MapService as any).Instance.paths.ShortestUnweightedPath.mock.calls[0];
    expect(from.x).toBe(1);
    expect(from.y).toBe(2);
    expect(to.x).toBe(4);
    expect(to.y).toBe(2);
    expect(walk.path).toBe(path);
  });

  it('SG-02: the hold completes at SLEEP_DURATION and wakes the dwarf (AC 5)', () => {
    // Arrange — dwarf already on the door cell: the walk fast-path completes
    // on activation (path end == dwarf position), draining the stack.
    const path = [node(4, 2)];
    setupMapDouble(path);
    const { dwarf, goal } = makeHomedDwarf(4);
    dwarf.UpdateNeeds(SLEEP_INTERVAL); // tired via the public surface
    expect(dwarf.tired).toBe(true);

    // Act — frame 1 drains the walk; frame 2 begins the hold; then hold
    // frames of 10 s until the 60 s duration elapses.
    goal.Run(0.016);
    goal.Run(0.016);
    expect(goal.holding).toBe(true);
    for (let i = 0; i < 5; i++) {
      goal.Run(10);
      expect(goal.completed).toBe(false);
    }
    goal.Run(10); // elapsed reaches 60

    // Assert — the cycle completes and the Wake effect is observable.
    expect(goal.elapsed).toBeGreaterThanOrEqual(60);
    expect(goal.completed).toBe(true);
    expect(dwarf.tired).toBe(false);
    expect(dwarf.awakeTime).toBe(0);
  });

  it('SG-03: the hold keeps the dwarf in place — zero velocity contribution (AC 5, AC 8)', () => {
    // Arrange — dwarf on the door cell, hold engaged.
    const path = [node(4, 2)];
    setupMapDouble(path);
    const { dwarf, goal } = makeHomedDwarf(4);
    goal.Run(0.016);
    goal.Run(0.016);
    expect(goal.holding).toBe(true);
    const x = dwarf.position.x;
    const y = dwarf.position.y;

    // Act — hold frames.
    for (let i = 0; i < 10; i++) {
      const returnValue = goal.Run(0.5);

      // Assert — every hold frame contributes zero acceleration and the
      // dwarf never drifts.
      expect(returnValue.x).toBe(0);
      expect(returnValue.y).toBe(0);
      expect(returnValue.z).toBe(0);
      expect(dwarf.position.x).toBe(x);
      expect(dwarf.position.y).toBe(y);
    }
  });

  it('SG-04: empty path degradation — walk completes immediately, hold still runs and wakes (R10)', () => {
    // Arrange — the paths double returns [] (unreachable door): no stuck
    // state allowed, the dwarf sleeps in place.
    setupMapDouble([]);
    const { dwarf, goal } = makeHomedDwarf(4);
    dwarf.UpdateNeeds(SLEEP_INTERVAL);

    // Act — frame 1 drains the empty walk; frame 2 begins the hold; then
    // hold frames until the duration elapses.
    goal.Run(0.016);
    expect(goal.subGoals.Size()).toBe(0);
    goal.Run(0.016);
    expect(goal.holding).toBe(true);
    for (let i = 0; i < 5; i++) {
      goal.Run(10);
    }
    goal.Run(10);

    // Assert — the cycle completes (wake fired, goal done — no loop).
    expect(goal.completed).toBe(true);
    expect(dwarf.tired).toBe(false);
    expect(dwarf.awakeTime).toBe(0);
  });

  it('SG-05: full cycle order — walk, then hold, then wake, then complete (AC 3 → AC 5)', () => {
    // Arrange — dwarf on the door cell (degenerate walk: the door fast-path);
    // record the phase events as they fire.
    const path = [node(4, 2)];
    setupMapDouble(path);
    const { dwarf, goal } = makeHomedDwarf(4);
    const events: string[] = [];
    const pushSpy = jest.spyOn(goal.subGoals, 'Push').mockImplementation(() => {
      events.push('walk');
    });
    let holdingValue = false;
    Object.defineProperty(goal, 'holding', {
      get: () => holdingValue,
      set: (v: boolean) => {
        if (v && !holdingValue) events.push('hold');
        holdingValue = v;
      },
      configurable: true,
    });
    const wakeSpy = jest.spyOn(dwarf, 'Wake').mockImplementation(() => {
      events.push('wake');
    });

    // Act — drive the full cycle (walk drain → 60 s hold).
    goal.Run(0.016);
    goal.Run(0.016);
    for (let i = 0; i < 6; i++) {
      goal.Run(10);
    }
    if (goal.completed) events.push('complete');

    // Assert — the exact event order.
    expect(pushSpy).toHaveBeenCalled();
    expect(events).toEqual(['walk', 'hold', 'wake', 'complete']);

    pushSpy.mockRestore();
    wakeSpy.mockRestore();
  });

  it('SG-06: sprite key stays Idle/0 while holding — no texture miss (R3, D7)', () => {
    // Arrange — dwarf on the door cell, hold engaged.
    const path = [node(4, 2)];
    setupMapDouble(path);
    const { goal } = makeHomedDwarf(4);
    goal.Run(0.016);
    goal.Run(0.016);
    expect(goal.holding).toBe(true);

    // Act + Assert — mid-hold the composite reports its own Idle name/state
    // (a 'Sleep' key would render the dwarf blank every frame).
    expect(goal.GetName()).toBe('Idle');
    expect(goal.GetState()).toBe(0);
  });
});
