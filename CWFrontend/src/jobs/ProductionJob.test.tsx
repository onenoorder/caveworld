import { Vector3 } from 'three';
import { JobService, InventoryService } from '_services/index';
import { ProductionJob } from './ProductionJob';
import { Woodworks } from '_buildings/factories/Woodworks';
import { IDwarf } from '_dwarfs/index';

// CAV-034 test design suite PJG (TC-U14..U16, TC-U19; risks R3/R4): the
// assignment gate and release trigger of the production job. The existing
// WDK/PJ suites (in Woodworks.test) own the registration/processing state
// machine; this suite pins ONLY the CAV-034 overrides — CanAssign reads the
// live flag, ShouldRelease mirrors it, and JobService.Find flips visibility
// purely on the gate with the queue never mutated.

function makeDwarf(x: number, y: number): IDwarf {
  return {
    position: new Vector3(x, y, 0),
    carriedItem: null,
    carriedCount: 0,
  } as unknown as IDwarf;
}

function makeBuiltWoodworks(): Woodworks {
  const woodworks = new Woodworks(new Vector3(0, 0, 0));
  woodworks.state = 4;
  return woodworks;
}

describe('ProductionJob operational gate (CAV-034 PJG)', () => {
  beforeEach(() => {
    JobService.Setup();
    InventoryService.Setup();
  });

  it('PJG-01 (TC-U14): CanAssign reads the flag — true when On, false when Off', () => {
    // Arrange — a registered job on a built Woodworks.
    const woodworks = makeBuiltWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const dwarf = makeDwarf(7, 7);

    // Act + Assert — On accepts…
    expect(job.CanAssign(dwarf)).toBe(true);

    // …Off refuses (the flag, not the dwarf — the parameter is unused).
    woodworks.SetOperational(false);
    expect(job.CanAssign(dwarf)).toBe(false);
    expect(job.CanAssign(makeDwarf(0, 0))).toBe(false);

    // …On again re-opens (AC4 — no re-registration in between).
    woodworks.SetOperational(true);
    expect(job.CanAssign(dwarf)).toBe(true);
  });

  it('PJG-02 (TC-U15): an OFF building is invisible to JobService.Find — no queue mutation (AC2)', () => {
    // Arrange
    const woodworks = makeBuiltWoodworks();
    woodworks.Tick(0.016);
    const dwarf = makeDwarf(7, 7);
    expect(JobService.Instance.Find(dwarf)).not.toBeNull();

    // Act
    woodworks.SetOperational(false);
    const found = JobService.Instance.Find(dwarf);

    // Assert — the funnel consults CanAssign: no job handed out, and the
    // permanent job stays registered (exactly one queue entry — Find never
    // removed or reordered it; risk R3 pinned).
    expect(found).toBeNull();
    expect(JobService.Instance.jobs).toHaveLength(1);
  });

  it('PJG-03 (TC-U16): toggling back ON re-opens dispatch — the job never left the queue (AC4)', () => {
    // Arrange
    const woodworks = makeBuiltWoodworks();
    woodworks.Tick(0.016);
    const dwarf = makeDwarf(7, 7);
    woodworks.SetOperational(false);
    expect(JobService.Instance.Find(dwarf)).toBeNull();

    // Act
    woodworks.SetOperational(true);

    // Assert — the same job instance, still index 0, dispatchable again.
    const found = JobService.Instance.Find(dwarf);
    expect(found).not.toBeNull();
    expect(found).toBe(JobService.Instance.jobs[0]);
    expect(JobService.Instance.jobs).toHaveLength(1);
  });

  it('PJG-04 (TC-U19): ShouldRelease mirrors the live flag — false when On, true when Off (AC5)', () => {
    // Arrange — an assigned worker on an On building.
    const woodworks = makeBuiltWoodworks();
    woodworks.Tick(0.016);
    const job = JobService.Instance.jobs[0] as ProductionJob;
    const worker = makeDwarf(0, 0);
    job.AddDwarf(worker);

    // Act + Assert — the live read, both directions: On keeps the worker…
    expect(job.ShouldRelease(worker)).toBe(false);

    // …Off releases at the next boundary…
    woodworks.SetOperational(false);
    expect(job.ShouldRelease(worker)).toBe(true);

    // …and a boundary-landing ON flip (OFF→ON before release ran) continues
    // the worker seamlessly (the lazy-evaluation corollary, D4).
    woodworks.SetOperational(true);
    expect(job.ShouldRelease(worker)).toBe(false);
  });
});
