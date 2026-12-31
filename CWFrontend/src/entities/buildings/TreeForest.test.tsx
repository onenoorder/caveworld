import { MeshBasicMaterial, Vector3 } from 'three';
import { EntityService, InventoryService, JobService, MapService, TextureService } from '_services/index';
import { SmallStorageHouse, TreeForest } from '_buildings/index';
import { TreeHarvestJob } from '_jobs/index';
import { IDwarf } from '_entities/dwarfs/index';
import { ItemIds } from '_utilities/Enums';

// CAV-038: stand-cell reachability for the tree harvest (the bamboo twin).
// Trees occupy a 1-wide x 3-tall column; the walk-graph double models
// MapService's real contract (nodes exist only where Free/AddPosition placed
// them), so occupied neighbor cells have no node and must not be stand cells.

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
    RemoveBambooSection: jest.fn(() => true),
    RemoveTreeSection: jest.fn((forest: TreeForest, sectionId: number) =>
      forest.RemoveSection(sectionId) !== null),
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

function makePlantedForest(positions: Vector3[]): TreeForest {
  const forest = new TreeForest(positions[0], () => null);
  forest.BuildObject();
  forest.Plant();
  positions.slice(1).forEach(position => forest.AddSeededSection(position));
  return forest;
}

function sectionAt(forest: TreeForest, x: number, y: number) {
  const section = forest.sections.find(section =>
    section.position.x === x && section.position.y === y);
  expect(section).toBeDefined();
  return section!;
}

describe('TreeForest stand-cell reachability (CAV-038)', () => {
  let walkNodes: Vector3[];

  beforeEach(() => {
    walkNodes = setupServices().walkNodes;
  });

  // -- GetHarvestTarget: the reachability-aware stand cell -----------------

  it('TC-HT1 (AC-4): falls back to LEFT, then below/above the 1x3 column', () => {
    // Arrange — left cell walkable, right cell is the neighbor tree.
    const leftForest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0));
    expect(leftForest.GetHarvestTarget(sectionAt(leftForest, 10, 10).id))
      .toEqual(new Vector3(9, 10, 0));

    // Act + Assert — below the base only (nodes reset per scenario).
    const belowForest = makePlantedForest([new Vector3(10, 10, 0)]);
    walkNodes.length = 0;
    walkNodes.push(new Vector3(10, 9, 0));
    expect(belowForest.GetHarvestTarget(belowForest.sections[0].id).y).toBe(9);

    // Act + Assert — above the top only (y = base + 3).
    const aboveForest = makePlantedForest([new Vector3(10, 10, 0)]);
    walkNodes.length = 0;
    walkNodes.push(new Vector3(10, 13, 0));
    expect(aboveForest.GetHarvestTarget(aboveForest.sections[0].id).y).toBe(13);
  });

  it('TC-HT2 (AC-4/AC-5): keeps the RIGHT stand cell when it is a walk node', () => {
    // Arrange
    const forest = makePlantedForest([new Vector3(10, 10, 0)]);
    walkNodes.push(new Vector3(11, 10, 0));

    // Act
    const target = forest.GetHarvestTarget(forest.sections[0].id);

    // Assert — today's right-side convention preserved when reachable.
    expect(target).toEqual(new Vector3(11, 10, 0));
  });

  it('TC-HT3 (AC-4): prefers right over left over below/above', () => {
    // Arrange — right AND left walkable → right wins.
    const bothSides = makePlantedForest([new Vector3(10, 10, 0)]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(11, 10, 0));
    expect(bothSides.GetHarvestTarget(bothSides.sections[0].id).x).toBe(11);

    // Act + Assert — left AND below walkable → left wins (nodes reset).
    const leftAndBelow = makePlantedForest([new Vector3(10, 10, 0)]);
    walkNodes.length = 0;
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(10, 9, 0));
    expect(leftAndBelow.GetHarvestTarget(leftAndBelow.sections[0].id).x).toBe(9);
  });

  it('TC-HT4: throws when the section left the forest or no stand cell exists', () => {
    // Arrange — a fully enclosed probe section (no walk nodes anywhere).
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(10, 13, 0),
    ]);

    // Act + Assert
    expect(() => forest.GetHarvestTarget(sectionAt(forest, 11, 10).id))
      .toThrow(/no walkable stand cell/);
    expect(() => forest.GetHarvestTarget(9999))
      .toThrow('Tree section 9999 no longer belongs to its forest');
  });

  // -- EnsureHarvestJob: no doomed reservations ----------------------------

  it('TC-RT1 (AC-3): reserves NOTHING when no section has a walkable stand cell', () => {
    // Arrange
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);

    // Act
    forest.Tick(900);

    // Assert
    expect(forest.MatureSectionCount).toBe(3);
    expect(JobService.Instance.jobs).toHaveLength(0);
    expect(forest.sections.every(section => section.reservedJobId === null)).toBe(true);
  });

  it('TC-RT2 (AC-3): reserves only reachable sections in a mixed forest', () => {
    // Arrange — only the leftmost tree has a stand cell.
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0));

    // Act
    forest.Tick(900);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    expect(job.sectionIds).toEqual([sectionAt(forest, 10, 10).id]);
    expect(job.tasks.Size()).toBe(1);
    expect(job.dwarfsLimit).toBe(1);
  });

  it('TC-RT3 (AC-3/AC-4): the reserved tree harvests from its fallback cell and grants 3 Logs', () => {
    // Arrange — the twin repro: right cell of the first tree is the neighbor
    // tree; the LEFT cell is walkable.
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    forest.Tick(900);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    const dwarf = makeDwarf(9, 10);

    // Act — a 60 s harvest driven through the real forest Tick.
    const firstId = job.sectionIds[0];
    expect(forest.GetHarvestTarget(firstId)).toEqual(new Vector3(9, 10, 0));
    expect(forest.TryStartHarvest(firstId, job.id, dwarf)).toBe(true);
    forest.Tick(59);
    expect(forest.sections.some(section => section.id === firstId)).toBe(true);
    forest.Tick(1);

    // Assert
    expect(forest.sections.some(section => section.id === firstId)).toBe(false);
    expect(dwarf.carriedItem).toBe(ItemIds.Log);
    expect(dwarf.carriedCount).toBe(3);
  });

  // -- Full-coverage helpers for the gated module --------------------------

  it('TC-CT1: reports forest geometry, seeding state, and job ownership', () => {
    // Arrange
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));

    // Act + Assert — planted/seeded forests report as built (CAV-004 D6).
    expect(forest.IsBuild()).toBe(true);
    forest.Tick(900);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    expect(forest.IsHarvestJobActive(job.id)).toBe(true);
    expect(forest.IsHarvestJobActive(job.id + 1)).toBe(false);
    expect(forest.GetLeftCorner()).toEqual(new Vector3(10, 10, 0));
    expect(forest.GetRightCorner()).toEqual(new Vector3(12, 10, 0));
    expect(forest.ContainsCell(10, 12)).toBe(true);
    expect(forest.ContainsCell(10, 13)).toBe(false);
    expect(forest.MatureSectionCount).toBe(3);
    expect(forest.ResolveForest()).toBe(forest);
    forest.CancelHarvestJob();
    expect(forest.IsHarvestJobActive(job.id)).toBe(false);
  });

  it('TC-CT2: IsConnectedTo and Absorb merge touching forests and drain the absorbed one', () => {
    // Arrange
    const parent = makePlantedForest([new Vector3(30, 10, 0)]);
    const child = makePlantedForest([new Vector3(31, 10, 0)]);
    const distant = makePlantedForest([new Vector3(40, 10, 0)]);

    // Act + Assert
    expect(parent.IsConnectedTo(child)).toBe(true);
    expect(parent.IsConnectedTo(distant)).toBe(false);
    expect(parent.IsConnectedTo(parent)).toBe(false);

    parent.Absorb(child);
    expect(parent.sections).toHaveLength(2);
    expect(child.sections).toHaveLength(0);
    expect(child.IsAbsorbed).toBe(true);
    child.Tick(1); // absorbed guard: returns immediately
    expect(child.IsSectionHarvestComplete(999)).toBe(true); // resolves to survivor

    // Act + Assert — the absorbed guard short-circuits the harvest seam and
    // FindSection resolves through the survivor.
        child.Absorb(child); // self-absorb: resolves equal, returns
    expect(child.TryStartHarvest(parent.sections[0].id, 1, makeDwarf())).toBe(false);
    expect(child.IsSectionHarvestComplete(parent.sections[0].id)).toBe(false);
    expect(child.frame).toBe(0); // the frame getter resolves through the survivor

    // Act + Assert — the absorbed handle resolves unknown-id probes through
    // the survivor (GetHarvestTarget → FindSection).
    expect(() => child.GetHarvestTarget(9999))
      .toThrow('Tree section 9999 no longer belongs to its forest');
    walkNodes.push(new Vector3(31, 10, 0)); // the right stand cell of (30,10)
    expect(child.GetHarvestTarget(parent.sections[0].id))
      .toEqual(parent.GetHarvestTarget(parent.sections[0].id));
  });

  it('TC-CT3: Destroy clears sections and the empty-forest rebuild covers the stub branch', () => {
    // Arrange
    const forest = makePlantedForest([new Vector3(10, 10, 0)]);

    // Act
    forest.Destroy();
    expect(forest.sections).toHaveLength(0);

    // Assert — UpdateBounds' empty-sections branch.
    forest.BuildObject();
    expect(forest.GetLeftCorner()).toEqual(new Vector3(10, 10, 0));
    expect(forest.GetRightCorner()).toEqual(new Vector3(10, 10, 0));
  });

  it('TC-CT4: CreateMaterial builds an invisible overlay material', () => {
    // Arrange
    const forest = new TreeForest(new Vector3(4, 2, 0), () => null);

    // Act + Assert
    const material = forest.CreateMaterial() as MeshBasicMaterial;
    expect(material).toBeInstanceOf(MeshBasicMaterial);
    expect(material.transparent).toBe(true);
  });

  it('TC-CT5: RemoveSection returns null for unknown ids', () => {
    // Arrange
    const forest = makePlantedForest([new Vector3(10, 10, 0)]);

    // Act + Assert
    expect(forest.RemoveSection(9999)).toBeNull();
  });

  it('TC-CT4b: Seed registers an offspring and Plant keeps an unplanted forest pending', () => {
    // Arrange — an un-planted forest idles through ticks (Plant's guard).
    const forest = new TreeForest(new Vector3(4, 2, 0), () => null);
    forest.BuildObject();
    forest.Tick(1000);
    expect(forest.IsBuild()).toBe(false);

    // Act + Assert — Seed registers the offspring (the entity-less path
    // used by tests and the registry seam).
    const offspring = forest.Seed(new Vector3(5, 2, 0)) as TreeForest;
    expect(offspring).toBe(forest);
    expect(forest.sections).toHaveLength(2);
    expect(forest.IsBuild()).toBe(true);
  });

  it('TC-CT4c: seeds through the random GetSeedCells path with source-less forests', () => {
    // Arrange — a source-less mature forest (the production seeding path;
    // GetSeedCells candidates come from EntityService). Only the right-touch
    // cell (11,10) is connected for trees; the foreign cell is filtered.
            const forest = new TreeForest(new Vector3(10, 10, 0));
    forest.BuildObject();
    forest.Plant();
    forest.sections[0].frame = 15;
    forest.sections[0].growthElapsedSincePlanted = 15 * 60;
    (MapService as any).Instance.CanPlace = jest.fn(() => true);
    (EntityService as any).Instance.GetSeedCells = jest.fn(() => [
      new Vector3(11, 10, 0),
      new Vector3(30, 10, 0),
    ]);

    // Act — one roll inside the first seeding slot.
    forest.Tick(451);

        // Assert
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledTimes(1);
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledWith(forest, new Vector3(11, 10, 0));

    // Act + Assert — no candidates at all → the null branch (no enqueue).
    (EntityService as any).Instance.GetSeedCells = jest.fn(() => []);
    (EntityService as any).Instance.EnqueueSeed = jest.fn();
    forest.Tick(60);
    expect(EntityService.Instance.EnqueueSeed).not.toHaveBeenCalled();
  });

  it('TC-CT7: the catch-up loop rolls exactly once per 60 s slot under a single large tick', () => {
    // Arrange
    const matureTreeCell = new Vector3(11, 10, 0);
    const forest = new TreeForest(new Vector3(10, 10, 0), () => matureTreeCell);
    forest.BuildObject();
    forest.Plant();
    forest.AddSeededSection(new Vector3(12, 10, 0));
    (MapService as any).Instance.CanPlace = jest.fn(() => true);

    // Act — 900 s crosses two seeding slots.
    forest.Tick(900);

    // Assert — exactly one roll per slot, no burst.
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledTimes(1);
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledWith(forest, matureTreeCell);
  });

  it('TC-CT8: throws when a harvested section cannot be removed from the forest', () => {
    // Arrange
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    forest.Tick(900);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    forest.TryStartHarvest(job.sectionIds[0], job.id, makeDwarf(9, 10));
    forest.Tick(59);

    // Act — break the registry seam before the completing tick…
    (EntityService as any).Instance.RemoveTreeSection = jest.fn(() => false);

    // Assert — …the completing Tick surfaces the inconsistent registry.
    expect(() => forest.Tick(1)).toThrow(/could not be removed from its forest/);
  });

  it('TC-CT9: stores harvested Logs into the nearest storage (haul contract intact)', () => {
    // Arrange
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    const storage = new SmallStorageHouse(new Vector3(11, 10, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);
    forest.Tick(900);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    const dwarf = makeDwarf(9, 10);

    // Act — harvest BOTH reserved sections, storing through the real InventoryService.
    forest.TryStartHarvest(job.sectionIds[0], job.id, dwarf);
    forest.Tick(60);
        InventoryService.Instance.Deposit(dwarf, storage, dwarf.carriedCount);
    expect(InventoryService.Instance.Count(storage, ItemIds.Log)).toBe(3);
    expect(dwarf.carriedCount).toBe(0);
    const otherDwarf = makeDwarf(13, 10);
    forest.TryStartHarvest(job.sectionIds[1], job.id, otherDwarf);
    forest.Tick(60); // the completing Tick already closes the finished job

    // Act — the single-mature terminal state closes the job on the next Tick
    // (EnsureHarvestJob's IsCompleted branch), leaving no reservations.
    forest.Tick(1);
    expect(JobService.Instance.jobs).toHaveLength(0);
    expect(forest.sections.every(section => section.reservedJobId === null)).toBe(true);
  });

  it('TC-CT10: the boundary-distance tiebreak orders the column edge sections first', () => {
    // Arrange — a 1-wide vertical forest, all flanks walkable (both sides).
    const positions: Vector3[] = [10, 13, 16, 19, 22].map(y => new Vector3(10, y, 0));
    const forest = makePlantedForest(positions);
    for (const y of [10, 13, 16, 19, 22]) {
      walkNodes.push(new Vector3(9, y, 0), new Vector3(11, y, 0));
    }

    // Act
    forest.Tick(900);

    // Assert — edge trees (y=10, y=22) before the interior (y=13, y=19).
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    const selected = job.sectionIds.map(id =>
      forest.sections.find(section => section.id === id)!);
    expect(selected).toHaveLength(4);
    expect(selected.map(section => section.position.y)).toEqual([10, 22, 13, 19]);
  });

  it('TC-CT11: re-planning after a cancel reserves only the reachable section', () => {
    // Arrange — 3 mature sections, one already harvesting. Both flank
    // sections keep walk nodes; the re-plan after the cancel must reserve
    // only the reachable candidate, never an unreachable one.
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(13, 10, 0));
    forest.Tick(900);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    expect(job.sectionIds).toHaveLength(2);
    forest.TryStartHarvest(job.sectionIds[0], job.id, makeDwarf(9, 10));

    // Act — release the job bookkeeping; the next Tick re-plans with
    // slots = 3 mature - 1 active - 1 reserve = 1 and exactly one candidate
    // (the untouched flank, whose stand cell is walkable).
    forest.CancelHarvestJob();
    forest.Tick(1);

    // Assert — a replacement job exists, holds only the reachable section,
    // and the unreachable middle section stays unreserved.
    expect(JobService.Instance.jobs).toHaveLength(1);
    const replacement = JobService.Instance.jobs[0] as TreeHarvestJob;
    expect(replacement).not.toBe(job);
    expect(replacement.sectionIds).toHaveLength(1);
    expect(forest.sections.filter(section => section.IsHarvesting)).toHaveLength(1);
        expect(sectionAt(forest, 11, 10).reservedJobId).toBeNull();

    // Act — start the replacement too: the next Tick computes
    // slots = 3 - 2 active - 1 = 0 → the slots-exhausted branch, no new job.
    forest.TryStartHarvest(replacement.sectionIds[0], replacement.id, makeDwarf(13, 10));
    forest.CancelHarvestJob();
    forest.Tick(1);

    // Assert — both harvests keep running, nothing new reserved.
    expect(JobService.Instance.jobs).toHaveLength(0);
    expect(forest.sections.filter(section => section.IsHarvesting)).toHaveLength(2);
  });

  it('TC-CT12: degenerate geometry — same-cell sections and idempotent Plant', () => {
    // Arrange — three sections at the SAME cell (the registry normally
    // prevents this; AddSeededSection does not): the sort's degenerate
    // boundary-distance branch must not crash.
    const forest = new TreeForest(new Vector3(10, 10, 0), () => null);
    forest.BuildObject();
    forest.Plant();
    forest.AddSeededSection(new Vector3(10, 10, 0));
    forest.AddSeededSection(new Vector3(10, 10, 0));
    forest.Plant(); // idempotent: the already-planted guard returns
    walkNodes.push(new Vector3(9, 10, 0), new Vector3(11, 10, 0));
    forest.sections.forEach(section => {
      section.frame = 15;
      section.growthElapsedSincePlanted = 15 * 60;
    });

    // Act — one mature-enough tick plans the job through the degenerate sort.
    forest.Tick(900);

    // Assert
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    expect(job.sectionIds).toHaveLength(2);

    // Act + Assert — the defensive absorbed FindSection branch resolves
    // through the survivor (no public caller reaches it while absorbed;
    // invoked directly — TS privacy is compile-time only).
    const survivor = new TreeForest(new Vector3(40, 10, 0), () => null);
    survivor.BuildObject();
    survivor.Absorb(forest);
    expect((forest as any).IsAbsorbed).toBe(true);
    expect((forest as any).FindSection(survivor.sections[0].id))
      .toBe(survivor.sections[0]);
  });
});
