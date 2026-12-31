import { MeshBasicMaterial, Vector3 } from 'three';
import { EntityService, InventoryService, JobService, MapService, TextureService } from '_services/index';
import { BambooField, SmallStorageHouse } from '_buildings/index';
import { BambooHarvestJob } from '_jobs/index';
import { IDwarf } from '_entities/dwarfs/index';
import { ItemIds } from '_utilities/Enums';

// CAV-038: stand-cell reachability for the bamboo harvest.
//
// The walk-graph double models MapService's real contract: walk nodes exist
// ONLY where Free (or an explicit AddPosition) placed them — a cell occupied
// by a bamboo section (registered via MapService.Build) never has a node, so
// GetHarvestTarget must not return it.

function setupServices() {
  const textureNames: string[] = [];
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn((name: string) => {
      textureNames.push(name);
      return fakeTexture;
    }),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
  };
  (EntityService as any).Instance = {
    buildings: [],
    GetSeedCells: jest.fn(() => [] as Vector3[]),
    EnqueueSeed: jest.fn(),
    RemoveBambooSection: jest.fn((field: BambooField, sectionId: number) =>
      field.RemoveSection(sectionId) !== null),
    RemoveTreeSection: jest.fn(() => true),
  };
  const walkNodes: Vector3[] = [];
  (MapService as any).Instance = {
    CanPlace: jest.fn(() => false),
    Build: jest.fn(),
    Free: jest.fn((position: Vector3, _height: number, width: number) => {
      for (let x = position.x; x < position.x + width; x++)
        walkNodes.push(new Vector3(x, position.y, 0));
    }),
    paths: {
      HasPosition: jest.fn((position: Vector3) =>
        walkNodes.some(node => node.x === position.x && node.y === position.y)),
      AddPosition: jest.fn((position: Vector3) => walkNodes.push(position.clone())),
      ShortestUnweightedPath: jest.fn(() => []),
    },
  };
  JobService.Setup();
  InventoryService.Setup();
  return { textureNames, walkNodes };
}

function makeDwarf(x = 9, y = 10): IDwarf {
  return {
    position: new Vector3(x, y, 0),
    carriedItem: null,
    carriedCount: 0,
  } as IDwarf;
}

function makePlantedField(sections: Vector3[]): BambooField {
  const field = new BambooField(sections[0], () => null);
  field.BuildObject();
  field.Plant();
  sections.slice(1).forEach(position => field.AddSeededSection(position));
  return field;
}

function sectionAt(field: BambooField, x: number, y: number) {
  const section = field.sections.find(section =>
    section.position.x === x && section.position.y === y);
  expect(section).toBeDefined();
  return section!;
}

describe('BambooField stand-cell reachability (CAV-038)', () => {
  let walkNodes: Vector3[];

  beforeEach(() => {
    walkNodes = setupServices().walkNodes;
  });

  // -- GetHarvestTarget: the reachability-aware stand cell -----------------

  it('TC-H1 (AC-1): falls back to the LEFT stand cell when the right cell is occupied by the next section', () => {
    // Arrange — two touching sections; only the cell left of the first has a
    // walk node (the right cell is the neighbor section itself).
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0));

    // Act
    const target = field.GetHarvestTarget(sectionAt(field, 10, 10).id);

    // Assert
    expect(target.x).toBe(9);
    expect(target.y).toBe(10);
    expect(MapService.Instance.paths.HasPosition(target)).toBe(true);
  });

  it('TC-H2 (AC-5): keeps the RIGHT stand cell when it is a walk node', () => {
    // Arrange — one section, the free cell right of it has a walk node.
    const field = makePlantedField([new Vector3(10, 10, 0)]);
    walkNodes.push(new Vector3(11, 10, 0));

    // Act
    const target = field.GetHarvestTarget(sectionAt(field, 10, 10).id);

    // Assert — today's visual convention preserved when reachable.
    expect(target.x).toBe(11);
    expect(target.y).toBe(10);
  });

  it('TC-H3: falls back below, then above the 1x2 column', () => {
    // Arrange — below the base only.
    const belowField = makePlantedField([new Vector3(10, 10, 0)]);
    walkNodes.push(new Vector3(10, 9, 0));
    expect(belowField.GetHarvestTarget(belowField.sections[0].id).y).toBe(9);

    // Act + Assert — above the top only (y = base + height); the node set is
    // reset per scenario so the below node cannot leak into this probe.
    const aboveField = makePlantedField([new Vector3(10, 10, 0)]);
    walkNodes.length = 0;
    walkNodes.push(new Vector3(10, 12, 0));
    expect(aboveField.GetHarvestTarget(aboveField.sections[0].id).y).toBe(12);
  });

  it('TC-H4: prefers right over left, and left over below/above', () => {
    // Arrange — right AND left walkable → right wins.
    const bothSides = makePlantedField([new Vector3(10, 10, 0)]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(11, 10, 0));
    expect(bothSides.GetHarvestTarget(bothSides.sections[0].id).x).toBe(11);

    // Act + Assert — left AND below walkable → left wins (nodes reset).
    const leftAndBelow = makePlantedField([new Vector3(10, 10, 0)]);
    walkNodes.length = 0;
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(10, 9, 0));
    expect(leftAndBelow.GetHarvestTarget(leftAndBelow.sections[0].id).x).toBe(9);
  });

  it('TC-H5: throws when the section no longer belongs to its field', () => {
    // Arrange
    const field = makePlantedField([new Vector3(10, 10, 0)]);
    walkNodes.push(new Vector3(11, 10, 0));

    // Act + Assert
    expect(() => field.GetHarvestTarget(9999))
      .toThrow('Bamboo section 9999 no longer belongs to its field');
  });

  it('TC-H6: throws defensively when no adjacent cell is a walk node', () => {
    // Arrange — a dense cluster: every adjacent cell of the probe section is
    // occupied or node-less bamboo (no walk nodes anywhere).
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(10, 12, 0),
    ]);

    // Act + Assert
    expect(() => field.GetHarvestTarget(sectionAt(field, 11, 10).id))
      .toThrow(/no walkable stand cell/);
  });

  // -- EnsureHarvestJob: no doomed reservations ----------------------------

  it('TC-R1 (AC-3): reserves NOTHING when no section has a walkable stand cell', () => {
    // Arrange — three mature sections, zero walk nodes: pre-fix this reserved
    // doomed sections and the harvest livelocked; post-fix the field waits.
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);

    // Act
    field.Tick(320);

    // Assert
    expect(field.MatureSectionCount).toBe(3);
    expect(JobService.Instance.jobs).toHaveLength(0);
    expect(field.sections.every(section => section.reservedJobId === null)).toBe(true);
  });

  it('TC-R2 (AC-3): reserves only sections with a stand cell in a mixed field', () => {
    // Arrange — only the leftmost section has a reachable stand cell.
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0));

    // Act
    field.Tick(320);

    // Assert — one job, only the reachable section reserved (slots allow 2,
    // but the other candidates have no stand cell).
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    expect(job.sectionIds).toEqual([sectionAt(field, 10, 10).id]);
    expect(job.tasks.Size()).toBe(1);
    expect(job.dwarfsLimit).toBe(1);
  });

  it('TC-R3 (AC-3): reaches full jobs unchanged when stand cells exist', () => {
    // Arrange — the classic row with both flank cells walkable.
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));

    // Act
    field.Tick(320);

    // Assert — two sections reserved, the middle one left unreserved.
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    expect(job.sectionIds).toHaveLength(2);
    expect(job.sectionIds).not.toContain(sectionAt(field, 11, 10).id);
  });

  it('TC-R4 (AC-1 green): the reserved section harvests from its fallback stand cell and grants 6 Bamboo', () => {
    // Arrange — the reported repro layout: the right cell of the first
    // section is the neighbor section; the LEFT cell is walkable.
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const dwarf = makeDwarf(9, 10);

    // Act — harvest the first reserved section from its LEFT stand cell.
    const firstId = job.sectionIds[0];
    expect(field.GetHarvestTarget(firstId)).toEqual(new Vector3(9, 10, 0));
    expect(field.TryStartHarvest(firstId, job.id, dwarf)).toBe(true);
    field.Tick(2);
    field.Tick(2);
    field.Tick(2);

    // Assert — the section is gone and the dwarf carries its 6 Bamboo.
    expect(field.sections.some(section => section.id === firstId)).toBe(false);
    expect(dwarf.carriedItem).toBe(ItemIds.Bamboo);
    expect(dwarf.carriedCount).toBe(6);
  });

  it('TC-R5 (AC-5): CancelHarvestJob keeps reservations of actively harvested sections', () => {
    // Arrange
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const harvestingSection = sectionAt(field, 10, 10);
    const idleSection = sectionAt(field, 12, 10);
    expect(field.TryStartHarvest(harvestingSection.id, job.id, makeDwarf(9, 10))).toBe(true);

    // Act
    field.CancelHarvestJob();

    // Assert — the idle reservation is released, the running one is kept.
    expect(idleSection.reservedJobId).toBeNull();
    expect(harvestingSection.reservedJobId).not.toBeNull();
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  // -- Full-coverage helpers for the gated module --------------------------

  it('TC-C1: reports field geometry (corners, ContainsCell, frame, mature count, ResolveField)', () => {
    // Arrange
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
    ]);
    field.sections[0].frame = 32;

    // Act + Assert
    expect(field.GetLeftCorner()).toEqual(new Vector3(10, 10, 0));
    expect(field.GetRightCorner()).toEqual(new Vector3(11, 10, 0));
    expect(field.ContainsCell(10, 11)).toBe(true);
    expect(field.ContainsCell(10, 12)).toBe(false);
    expect(field.frame).toBe(32);
    expect(field.fullyGrownTills).toBe(1);
    expect(field.MatureSectionCount).toBe(1);
    expect(field.ResolveField()).toBe(field);
    expect(field.IsBuild()).toBe(true);
  });

  it('TC-C2: Seed returns the resolved field and IsBuild starts false', () => {
    // Arrange — an unplanted field (no BuildObject yet: not built).
    const field = new BambooField(new Vector3(4, 2, 0), () => null);

    // Act + Assert
    expect(field.IsBuild()).toBe(false);
    expect(field.Seed(new Vector3(5, 2, 0))).toBe(field);
    expect(field.IsBuild()).toBe(true);
  });

  it('TC-C3: IsHarvestJobActive mirrors only the field-owned job id', () => {
    // Arrange
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));

    // Act + Assert
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    expect(field.IsHarvestJobActive(job.id)).toBe(true);
    expect(field.IsHarvestJobActive(job.id + 1)).toBe(false);
    field.CancelHarvestJob();
    expect(field.IsHarvestJobActive(job.id)).toBe(false);
  });

  it('TC-C4: IsConnectedTo and Absorb merge touching fields and drain the absorbed one', () => {
    // Arrange
    const parent = makePlantedField([new Vector3(30, 10, 0)]);
    const child = makePlantedField([new Vector3(31, 10, 0)]);
    const distant = makePlantedField([new Vector3(40, 10, 0)]);

    // Act + Assert — touch detection and the same-field short circuit.
    expect(parent.IsConnectedTo(child)).toBe(true);
    expect(parent.IsConnectedTo(distant)).toBe(false);
    expect(parent.IsConnectedTo(parent)).toBe(false);

    parent.Absorb(child);
    expect(parent.sections).toHaveLength(2);
    expect(child.sections).toHaveLength(0);
    expect(child.IsAbsorbed).toBe(true);
    child.Tick(1); // absorbed guard: returns immediately, no throw
    expect(child.IsSectionHarvestComplete(999)).toBe(true); // resolves to survivor

    // Act + Assert — the absorbed guard short-circuits the harvest seam and
    // FindSection resolves through the survivor.
    child.Absorb(child); // self-absorb: resolves equal, returns
    expect(child.TryStartHarvest(parent.sections[0].id, 1, makeDwarf())).toBe(false);
    expect(child.IsSectionHarvestComplete(parent.sections[0].id)).toBe(false);
    expect(() => child.GetHarvestTarget(9999))
      .toThrow('Bamboo section 9999 no longer belongs to its field');
    walkNodes.push(new Vector3(31, 10, 0)); // the right stand cell of (30,10)
    expect(child.GetHarvestTarget(parent.sections[0].id))
      .toEqual(parent.GetHarvestTarget(parent.sections[0].id));

    // Act + Assert — the defensive absorbed FindSection branch resolves
    // through the survivor (no public caller reaches it while absorbed;
    // invoked directly — TS privacy is compile-time only).
    expect((child as any).FindSection(parent.sections[0].id))
      .toBe(parent.sections[0]);

    // Act + Assert — Plant is idempotent (the already-planted guard).
    parent.Plant();
    expect(parent.sections[0].planted).toBe(true);
  });

  it('TC-C5: Destroy clears sections and the object rebuilds on the empty bounds branch', () => {
    // Arrange
    const field = makePlantedField([new Vector3(10, 10, 0)]);

    // Act
    field.Destroy();
    expect(field.sections).toHaveLength(0);

    // Assert — UpdateBounds' empty-sections branch + empty mesh rebuild.
    field.BuildObject();
    expect(field.GetLeftCorner()).toEqual(new Vector3(10, 10, 0));
    expect(field.GetRightCorner()).toEqual(new Vector3(10, 10, 0));
  });

  it('TC-C6: CreateMaterial builds an invisible overlay material', () => {
    // Arrange
    const field = new BambooField(new Vector3(4, 2, 0), () => null);

    // Act + Assert
    const material = field.CreateMaterial() as MeshBasicMaterial;
    expect(material).toBeInstanceOf(MeshBasicMaterial);
    expect(material.transparent).toBe(true);
  });

  it('TC-C7: RemoveSection returns null for unknown ids', () => {
    // Arrange
    const field = makePlantedField([new Vector3(10, 10, 0)]);

    // Act + Assert
    expect(field.RemoveSection(9999)).toBeNull();
  });

  it('TC-C8: seeds beside mature sections through the injectable source (accepted and filtered cells)', () => {
    // Arrange — a not-yet-mature field rolls no seed (GetSeedCell's
    // no-mature early return)…
    const field = makePlantedField([new Vector3(10, 10, 0)]);
    field.Tick(161);
    expect(EntityService.Instance.EnqueueSeed).not.toHaveBeenCalled();

    // …then a mature section makes the field a seeder; growthElapsed is
    // pinned so the growth clock stays capped at the mature frame while the
    // seeding clock (delta x 6) crosses the 960 s seed window in one tick.
    field.sections[0].frame = 32;
    field.sections[0].growthElapsed = 32 * 60;
    (MapService as any).Instance.CanPlace = jest.fn(() => true);

    // Act + Assert — the no-mature phase consumed the 960 s slot with a null
        // roll; after maturing, Tick(161) advances the clock to 1932 s: the
    // catch-up loop rolls the 16 elapsed slots (1020..1920) and every roll
    // enqueues the connected right-touch cell.
    field.seedCellSource = () => new Vector3(11, 10, 0);
    field.Tick(161);
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledTimes(16);
    const enqueued = (EntityService.Instance.EnqueueSeed as jest.Mock).mock.calls as
      Array<[unknown, Vector3]>;
    expect(enqueued.every(([, cell]) => cell.x === 11 && cell.y === 10)).toBe(true);

    // Act + Assert — a cell that is not connected to any section is filtered
    // before CanPlace even matters: the next rolls enqueue nothing.
    field.seedCellSource = () => new Vector3(30, 10, 0);
    field.Tick(60);
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledTimes(16);
  });

  it('TC-C9: seeds through the random GetSeedCells path with de-duplicated candidates', () => {
    // Arrange — no seedCellSource override (the production random path):
    // candidates come from EntityService. Both flank cells are connected for
    // bamboo, so the pick is one of them.
    // Only the right-touch cell (11,10) is connected to the section.
    const field = new BambooField(new Vector3(10, 10, 0));
    field.BuildObject();
    field.Plant();
    field.sections[0].frame = 32;
    field.sections[0].growthElapsed = 32 * 60;
    (MapService as any).Instance.CanPlace = jest.fn(() => true);
    (EntityService as any).Instance.GetSeedCells = jest.fn(() => [
      new Vector3(9, 10, 0),
      new Vector3(9, 10, 0),
      new Vector3(11, 10, 0),
    ]);

    // Act — one roll: Tick(161) advances the seeding clock past the 960 s
    // window (966 s) but not to the next 1020 s slot.
        // Both flank cells are connected for bamboo, so the pick is one of them.
    field.Tick(161);

    // Assert
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledTimes(1);
    const enqueued = (EntityService.Instance.EnqueueSeed as jest.Mock).mock.calls[0][1] as Vector3;
    expect([9, 11]).toContain(enqueued.x);
  });

  it('TC-C10: opens no second job while two sections harvest (slots exhausted)', () => {
    // Arrange — flank cells plus a below-cell for the middle section so two
    // sections are reservable and startable.
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(
      new Vector3(9, 10, 0), new Vector3(13, 10, 0), new Vector3(11, 9, 0));
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    expect(job.sectionIds).toHaveLength(2);
    field.TryStartHarvest(job.sectionIds[0], job.id, makeDwarf(9, 10));
    field.TryStartHarvest(job.sectionIds[1], job.id, makeDwarf(11, 9));

    // Act — release the job reservation bookkeeping, keep both harvests.
    field.CancelHarvestJob();
    field.Tick(1);

    // Assert — 3 mature - 2 active - 1 reserve = 0 slots → no new job.
    expect(JobService.Instance.jobs).toHaveLength(0);
  });

  it('TC-C11: closes a completed harvest job on the next field Tick', () => {
    // Arrange — flank cells plus a below-cell for the middle section.
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(
      new Vector3(9, 10, 0), new Vector3(13, 10, 0), new Vector3(11, 9, 0));
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const first = makeDwarf(9, 10);
    const second = makeDwarf(11, 9);
    field.TryStartHarvest(job.sectionIds[0], job.id, first);
    field.Tick(2); field.Tick(2); field.Tick(2);
    field.TryStartHarvest(job.sectionIds[1], job.id, second);
    field.Tick(2); field.Tick(2); field.Tick(2);

    // Assert — one mature section remains (the reserve-one rule) and the
    // completed job is removed from the queue on the next Tick.
    expect(field.MatureSectionCount).toBe(1);
    expect(job.IsCompleted()).toBe(true);
    field.Tick(1);
    expect(JobService.Instance.jobs).toHaveLength(0);
    expect(field.sections.every(section => section.reservedJobId === null)).toBe(true);
    expect(first.carriedCount).toBe(6);
    expect(second.carriedCount).toBe(6);
  });

  it('TC-C12: throws when a harvested section cannot be removed from the field', () => {
    // Arrange
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    field.TryStartHarvest(job.sectionIds[0], job.id, makeDwarf(9, 10));
    field.Tick(2); field.Tick(2); // drive the harvest close to completion

    // Act — break the registry seam before the completing tick…
    (EntityService as any).Instance.RemoveBambooSection = jest.fn(() => false);

    // Assert — …so the completing Tick surfaces the inconsistent registry.
    expect(() => field.Tick(2)).toThrow(/could not be removed from its field/);
  });

  it('TC-C13: sorts corner and boundary sections before the center for a 3x3 grid', () => {
    // Arrange — flank walk nodes for every row plus below-cells for the
    // center column, so 8 of 9 sections are reservable (slots = 9 - 1).
    const positions: Vector3[] = [];
    for (let y = 10; y <= 14; y += 2)
      for (let x = 10; x <= 12; x++)
        positions.push(new Vector3(x, y, 0));
    const field = makePlantedField(positions);
    for (const y of [10, 12, 14]) {
      walkNodes.push(new Vector3(9, y, 0), new Vector3(13, y, 0));
    }
    walkNodes.push(
      new Vector3(11, 9, 0), new Vector3(11, 11, 0), new Vector3(11, 13, 0));

    // Act
    field.Tick(320);

    // Assert
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const selected = job.sectionIds.map(id =>
      field.sections.find(section => section.id === id)!);
    const center = sectionAt(field, 11, 12);
    expect(selected).toHaveLength(8);
    expect(selected.slice(0, 4).every(section =>
      (section.position.x === 10 || section.position.x === 12) &&
      (section.position.y === 10 || section.position.y === 14))).toBe(true);
    expect(job.sectionIds).not.toContain(center.id);
  });

  it('TC-C14: stores harvested Bamboo into the nearest storage (haul contract intact)', () => {
    // Arrange
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    const storage = new SmallStorageHouse(new Vector3(11, 10, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const dwarf = makeDwarf(9, 10);

    // Act — harvest, then store through the real InventoryService.
    field.TryStartHarvest(job.sectionIds[0], job.id, dwarf);
    field.Tick(2); field.Tick(2); field.Tick(2);
    InventoryService.Instance.Deposit(dwarf, storage, dwarf.carriedCount);

    // Assert
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(6);
    expect(dwarf.carriedCount).toBe(0);
  });
});
