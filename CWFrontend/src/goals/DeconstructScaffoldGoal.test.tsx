import { Vector3 } from 'three';
import { ScaffoldService } from '_services/index';
import { Scaffold } from '_entities/index';
import { DeconstructScaffoldGoal } from './DeconstructScaffoldGoal';
import { IDwarf } from '_dwarfs/index';

// CAV-035 test design suite S: the per-scaffold removal leaf — first-time
// dedicated coverage (patch contract + the 100% methods/lines gate). The leaf
// is reused unchanged by the composite (architecture D6): a short state timer
// drives ScaffoldService.RemoveScaffold exactly once, then the leaf completes.
// ScaffoldService is doubled at the service boundary (suite convention); the
// scaffold itself is a real entity — the leaf never reads beyond handing it
// to the service.

function makeDwarf(): IDwarf {
  return {
    position: new Vector3(0, 0, 0),
    carriedItem: null,
    carriedCount: 0,
  } as any;
}

describe('DeconstructScaffoldGoal (CAV-035 S)', () => {
  let removeScaffold: jest.Mock;

  beforeEach(() => {
    removeScaffold = jest.fn();
    (ScaffoldService as any).Instance = { RemoveScaffold: removeScaffold };
  });

  it('S-01: completes after its timer and removes the scaffold exactly once', () => {
    // Arrange — one 0.9s tick passes the 0.2s threshold and drives state
    // past the > 4 gate in a single step.
    const scaffold = new Scaffold(new Vector3(1, 0, 0), 6);
    const goal = new DeconstructScaffoldGoal(makeDwarf(), scaffold);

    // Act
    goal.Run(0.9);

    // Assert — removed once, with exactly this leaf's scaffold.
    expect(removeScaffold).toHaveBeenCalledTimes(1);
    expect(removeScaffold).toHaveBeenCalledWith(scaffold);
    expect(goal.completed).toBe(true);
  });

  it('S-02: Run below the timer threshold does not remove', () => {
    // Arrange
    const scaffold = new Scaffold(new Vector3(1, 0, 0), 6);
    const goal = new DeconstructScaffoldGoal(makeDwarf(), scaffold);

    // Act — below-threshold tick, then the exact boundary tick.
    goal.Run(0.1);
    goal.Run(0.2);

    // Assert — the 0.2s gate is strict (0.2 > 0.2 is false): no removal,
    // no completion.
    expect(removeScaffold).not.toHaveBeenCalled();
    expect(goal.completed).toBe(false);
  });

  it('S-03: state accumulation caps and repeated Run beyond completion never re-removes', () => {
    // Arrange — a slow tick accumulates state without crossing the gate.
    const scaffold = new Scaffold(new Vector3(1, 0, 0), 6);
    const goal = new DeconstructScaffoldGoal(makeDwarf(), scaffold);
    goal.Run(0.3); // lastAction > 0.2, state += 3 → below the gate
    expect(removeScaffold).not.toHaveBeenCalled();

    // Act — finish the removal, then keep ticking past completion.
    goal.Run(0.6);
    expect(goal.completed).toBe(true);
    expect(() => {
      goal.Run(0.9);
      goal.Run(0.9);
      goal.Run(0.9);
    }).not.toThrow();

    // Assert — RemoveScaffold ran exactly once per scaffold (CAV-035 guard).
    expect(removeScaffold).toHaveBeenCalledTimes(1);
    expect(removeScaffold).toHaveBeenCalledWith(scaffold);
    expect(goal.completed).toBe(true);
  });

  it('S-04: leaf identity — Idle name, stored scaffold, zero init state', () => {
    // Arrange + Act (coverage of the trivial members for the 100% gate).
    const scaffold = new Scaffold(new Vector3(1, 0, 0), 6);
    const goal = new DeconstructScaffoldGoal(makeDwarf(), scaffold);

    // Assert
    expect(goal.GetName()).toBe('Idle');
    expect(goal.GetState()).toBe(0);
    expect(goal.scaffold).toBe(scaffold);
    expect(goal.lastAction).toBe(0);
    expect(goal.completed).toBe(false);
  });
});