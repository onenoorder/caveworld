import { Vector3 } from 'three';
import { Job } from './Job';
import { IDwarf } from '_dwarfs/index';

// CAV-034 test design suite JRB (TC-U17/TC-U18, risk R2): the base release
// seam. Job.tsx joins the pool this story (the ratchet rule), so the suite
// covers the FULL base-class surface — the pre-existing members through
// minimal concrete doubles and the two new CAV-034 members (base
// ShouldRelease always false; Release a no-op-safe splice). Every existing
// job must stay byte-identical: the base verdict is deliberately false.

// Minimal concrete Job — the abstract base is exercised directly. The ctor
// signature is (position, height, width, name, state, dwarfsLimit).
class TestJob extends Job {
  constructor(dwarfsLimit = 1) {
    super(new Vector3(5, 2, 0), 2, 3, 'TestJob', 0, dwarfsLimit);
  }
}

function makeDwarf(id: number): IDwarf {
  return { id } as unknown as IDwarf;
}

describe('Job base release seam (CAV-034 JRB)', () => {
  it('JRB-01 (TC-U17): base ShouldRelease is always false — every existing job byte-identical (R2)', () => {
    // Arrange
    const job = new TestJob();
    const dwarf = makeDwarf(1);
    job.AddDwarf(dwarf);

    // Act + Assert — the base verdict never releases, assigned or not.
    expect(job.ShouldRelease(dwarf)).toBe(false);
  });

  it('JRB-02 (TC-U18): Release splices a present dwarf out of the roster', () => {
    // Arrange
    const job = new TestJob();
    const dwarf = makeDwarf(1);
    job.AddDwarf(dwarf);
    expect(job.dwarfs).toEqual([dwarf]);

    // Act
    job.Release(dwarf);

    // Assert — the slot is free again.
    expect(job.dwarfs).toHaveLength(0);
    expect(job.IsFull()).toBe(false);
  });

  it('JRB-03 (TC-U18): Release of an absent dwarf is a safe no-op; a second call never throws', () => {
    // Arrange
    const job = new TestJob();
    const present = makeDwarf(1);
    const absent = makeDwarf(2);
    job.AddDwarf(present);

    // Act + Assert — releasing a never-added dwarf changes nothing, and
    // double-release stays silent (the idempotence the boundary path relies
    // on — architecture D4 corollary 8).
    expect(() => job.Release(absent)).not.toThrow();
    expect(job.dwarfs).toEqual([present]);
    expect(() => job.Release(present)).not.toThrow();
    expect(job.dwarfs).toHaveLength(0);
  });

  it('JRB-04: the pre-existing base surface stays green through a minimal double (regression guard)', () => {
    // Arrange — ctor fields, the task stack, the shape-based members.
    const job = new TestJob(2);
    const dwarf = makeDwarf(1);

    // Act + Assert — ctor contract and the unchanged members.
    expect(job.position).toEqual(new Vector3(5, 2, 0));
    expect(job.name).toBe('TestJob');
    expect(job.dwarfsLimit).toBe(2);
    expect(job.IsFull()).toBe(false);
    expect(job.CanAssign(dwarf)).toBe(true); // base shape gate
    job.AddDwarf(dwarf);
    expect(job.dwarfs).toEqual([dwarf]);
    expect(job.IsFull()).toBe(false); // 1 of 2 — the limit holds the gate
    expect(job.Work(dwarf)).toBeNull(); // empty stack → null
    expect(job.IsCompleted()).toBe(true); // empty stack → completed
    job.Destroy(); // drains the task stack silently (dwarfs untouched)
    expect(job.dwarfs).toEqual([dwarf]);
  });
});
