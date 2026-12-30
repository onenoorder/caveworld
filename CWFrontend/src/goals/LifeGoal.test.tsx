import { Vector3 } from 'three';
import { CompositeGoal, LifeGoal, SleepGoal, IdleGoal, IGoal } from '_goals/index';
import { JobService, MapService } from '_services/index';
import { MainHouse } from '_houses/index';
import { IDwarf, SLEEP_DURATION } from '_dwarfs/index';
import { IJob } from '_jobs/index';

// CAV-026 test design suite LG (LG-01..LG-04): the tired branch in
// LifeGoal.WhatsNext (architecture D5) — placed after the completed-job
// cleanup and before both job acquisition and continuation. The service seam
// is the real JobService with a Find spy (mock-at-boundary; the design loop
// never touches Three.js beyond a Vector3).

// Minimal IDwarf-shaped stub — WhatsNext only reads job/tired/home and the
// stubbed position the Goal base carries.
function makeStubDwarf(home: any, tired: boolean): IDwarf {
  return {
    position: new Vector3(2, 2, 0),
    home,
    tired,
    job: null,
    // The concrete contract ends a sleep hold by resetting the interval;
    // SleepGoal calls it through the IDwarf-typed reference when a driven
    // hold completes (LG-05). jest.fn so the call is observable.
    Wake: jest.fn(),
  } as unknown as IDwarf;
}

function makeStubJob(completed: boolean): IJob {
  return {
    position: new Vector3(5, 2, 0),
    IsCompleted: jest.fn(() => completed),
    IsFull: jest.fn(() => false),
    AddDwarf: jest.fn(),
    Work: jest.fn(() => null),
  } as unknown as IJob;
}

describe('LifeGoal tired branch (CAV-026 LG)', () => {
  beforeEach(() => {
    JobService.Setup();
  });

  it('reports the active goal structure without the life-cycle root', () => {
    const dwarf = makeStubDwarf(null, false);
    const goal = new LifeGoal(dwarf);
    const construction = new CompositeGoal(dwarf, 'Construction');
    const hauling = new CompositeGoal(dwarf, 'Hauling');
    hauling.subGoals.Push({ GetName: () => 'WalkLeft' } as IGoal);
    construction.subGoals.Push(hauling);
    goal.subGoals.Push(construction);

    expect(goal.GetGoalPath()).toBe('Construction > Hauling > WalkLeft');
  });

  it('LG-01: tired + home preempts job flow — SleepGoal pushed, Find not called, job slot reserved (AC 4, R9)', () => {
    // Arrange — a tired dwarf that still holds an open (incomplete) job.
    const house = new MainHouse(new Vector3(10, 2, 0));
    const dwarf = makeStubDwarf(house, true);
    const heldJob = makeStubJob(false);
    dwarf.job = heldJob;
    const findSpy = jest.spyOn(JobService.Instance, 'Find');
    const goal = new LifeGoal(dwarf);

    // Act
    goal.WhatsNext();

    // Assert — the sleep goal is pushed at the top of the stack…
    expect(goal.subGoals.Size()).toBe(1);
    expect(goal.subGoals.Peek()).toBeInstanceOf(SleepGoal);
    // …no job acquisition attempt happened…
    expect(findSpy).not.toHaveBeenCalled();
    // …and the held job stays assigned (slot reserved — D5, no release API).
    expect(dwarf.job).toBe(heldJob);
    expect(heldJob.AddDwarf).not.toHaveBeenCalled();
  });

  it('LG-02a: not tired, no jobs — unchanged flow ends on the IdleGoal path (AC 5)', () => {
    // Arrange — a fresh awake dwarf with no home and an empty job service.
    const dwarf = makeStubDwarf(null, false);
    const findSpy = jest.spyOn(JobService.Instance, 'Find').mockReturnValue(null);
    const goal = new LifeGoal(dwarf);

    // Act
    goal.WhatsNext();

    // Assert
    expect(findSpy).toHaveBeenCalledTimes(1);
    expect(dwarf.job).toBeNull();
    expect(goal.subGoals.Peek()).toBeInstanceOf(IdleGoal);
  });

  it('LG-02b: not tired, job available — unchanged Find/assignment/Work flow, task goal pushed (AC 5)', () => {
    // Arrange
    const dwarf = makeStubDwarf(null, false);
    const job = makeStubJob(false);
    const taskGoal = { GetName: () => 'Task' } as unknown as IGoal;
    (job.Work as jest.Mock).mockReturnValue(taskGoal);
    jest.spyOn(JobService.Instance, 'Find').mockReturnValue(job);
    const goal = new LifeGoal(dwarf);

    // Act
    goal.WhatsNext();

    // Assert — the job was assigned through the real flow and the task goal
    // it produced sits on the composite stack.
    expect(dwarf.job).toBe(job);
    expect(job.AddDwarf).toHaveBeenCalledWith(dwarf);
    expect(job.Work).toHaveBeenCalledWith(dwarf);
    expect(goal.subGoals.Peek()).toBe(taskGoal);
  });

  it('LG-03: completed-job cleanup precedes the tired branch — job cleared before sleeping (AC 6)', () => {
    // Arrange — tired dwarf whose held job has just completed.
    const house = new MainHouse(new Vector3(10, 2, 0));
    const dwarf = makeStubDwarf(house, true);
    dwarf.job = makeStubJob(true);
    const goal = new LifeGoal(dwarf);

    // Act
    goal.WhatsNext();

    // Assert — the cleanup ran first (job released)…
    expect(dwarf.job).toBeNull();
    // …and the sleep branch engaged after it.
    expect(goal.subGoals.Peek()).toBeInstanceOf(SleepGoal);
  });

  it('LG-04: tired + null home — no sleep branch, flow continues to Find/Idle (AC 7)', () => {
    // Arrange — tired but homeless: UpdateNeeds never flips this state's
    // behaviour; the decision loop must not push a SleepGoal without a home.
    const dwarf = makeStubDwarf(null, true);
    const findSpy = jest.spyOn(JobService.Instance, 'Find').mockReturnValue(null);
    const goal = new LifeGoal(dwarf);

    // Act
    goal.WhatsNext();

    // Assert
    expect(findSpy).toHaveBeenCalledTimes(1);
    expect(dwarf.job).toBeNull();
    expect(goal.subGoals.Peek()).toBeInstanceOf(IdleGoal);
    expect(goal.subGoals.Size()).toBe(1);
    expect(goal.subGoals.Peek()).not.toBeInstanceOf(SleepGoal);
  });

  it('LG-05: the composite completion re-enters WhatsNext — the sleep cycle loops until Wake clears tired (AC 5, D5)', () => {
    // Arrange — tired dwarf with home; the paths boundary is doubled with
    // empty paths so each SleepGoal drains instantly (sleep-in-place
    // degradation, SG-04 parity).
    (MapService as any).Instance = {
      paths: { ShortestUnweightedPath: jest.fn(() => []) },
    } as any;
    const house = new MainHouse(new Vector3(10, 2, 0));
    const dwarf = makeStubDwarf(house, true);
    const goal = new LifeGoal(dwarf);

    // Act — frame-by-frame through the composite cadence: Run 1 activates the
    // goal and pushes SleepGoal #1, whose empty walk drains inside the same
    // composite Run; Run 2 observes the drained stack, flipping SleepGoal #1
    // completed → the hold *begins* (elapsed 0 — the begin branch does not
    // accumulate); Run 3 advances the hold by the full SLEEP_DURATION —
    // SleepGoal #1 completes, calls Wake() and is popped mid-frame; Run 4
    // enters with the LifeGoal stack empty, so its completed flag flips and
    // the completion block re-enters WhatsNext (the decision point under
    // test). The stub's Wake is a bare spy, so tired persists and the
    // re-entry pushes SleepGoal #2 — the loop mechanism itself.
    goal.Run(0.016);
    const firstSleep = goal.subGoals.Peek();
    goal.Run(0.016);
    goal.Run(SLEEP_DURATION);
    goal.Run(0.016);

    // Assert — a fresh SleepGoal was pushed by the re-entered WhatsNext (a
    // different instance than #1 — the cycle genuinely looped), the completed
    // flag was reset by the re-entry block, and the hold end woke the dwarf.
    expect(goal.subGoals.Peek()).toBeInstanceOf(SleepGoal);
    expect(goal.subGoals.Peek()).not.toBe(firstSleep);
    expect(goal.completed).toBe(false);
    expect(dwarf.Wake).toHaveBeenCalledTimes(1);
  });
});
