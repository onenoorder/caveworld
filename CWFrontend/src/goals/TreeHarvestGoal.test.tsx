import { Vector3 } from 'three';
import { EntityService, InventoryService, JobService, MapService, TextureService } from '_services/index';
import { SmallStorageHouse, TreeForest } from '_buildings/index';
import { TreeHarvestGoal } from '_goals/index';
import { TreeHarvestJob } from '_jobs/index';
import { IDwarf } from '_entities/dwarfs/index';
import { ItemIds } from '_utilities/Enums';

// CAV-038: the tree harvest goal — the bamboo twin (AC-4). Empty-path skip
// guard (AC-2) and the reachable-stand-cell journey (AC-1) over the real
// forest/job/goal stack, with the same walk-graph boundary double.

function node(position: Vector3) {
  return {
    position: position.clone(),
    EqualsPosition: (other: Vector3) =>
      other.x === position.x && other.y === position.y,
  };
}

function setupServices(walkNodes: Vector3[]) {
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
  };
  (EntityService as any).Instance = {
    buildings: [] as any[],
    GetSeedCells: jest.fn(() => []),
    EnqueueSeed: jest.fn(),
    RemoveBambooSection: jest.fn(() => true),
    RemoveTreeSection: jest.fn((forest: TreeForest, sectionId: number) =>
      forest.RemoveSection(sectionId) !== null),
  };
  (MapService as any).Instance = {
    CanPlace: jest.fn(() => false),
    Build: jest.fn(),
    Free: jest.fn(),
    paths: {
      HasPosition: jest.fn((position: Vector3) =>
        walkNodes.some(walk => walk.x === position.x && walk.y === position.y)),
      AddPosition: jest.fn((position: Vector3) => walkNodes.push(position.clone())),
      ShortestUnweightedPath: jest.fn((from: Vector3, to: Vector3) => {
        // Faithful to Graph.ShortestUnweightedPath: [] when either endpoint
        // has no walk node (the mechanics of the empty-path livelock).
        const has = (p: Vector3) =>
          walkNodes.some(walk => walk.x === p.x && walk.y === p.y);
        if (!has(from) || !has(to))
          return [];
        if (from.x === to.x && from.y === to.y)
          return [node(to)];
        return [node(from), node(to)];
      }),
    },
  };
  JobService.Setup();
  InventoryService.Setup();
}

function makeDwarf(x: number, y: number, carriedItem: ItemIds | null = null, carriedCount = 0): IDwarf {
  return {
    position: new Vector3(x, y, 0),
    carriedItem,
    carriedCount,
    velocity: new Vector3(),
    velocityCalculate: new Vector3(),
    speed: new Vector3(1, 1, 1),
    maxSpeed: new Vector3(1, 1, 1),
    direction: new Vector3(1, 0, 0),
    rotation: 0,
  } as any;
}

// The reported repro layout for trees: three touching 1x3 columns with only
// the flank cells walkable — the RIGHT cell of every tree is occupied.
function makeReservedForest(): { forest: TreeForest; job: TreeHarvestJob } {
  const forest = new TreeForest(new Vector3(10, 10, 0), () => null);
  forest.BuildObject();
  forest.Plant();
  forest.AddSeededSection(new Vector3(11, 10, 0));
  forest.AddSeededSection(new Vector3(12, 10, 0));
  forest.Tick(900);
  const job = JobService.Instance.jobs[0] as TreeHarvestJob;
  expect(job).toBeDefined();
  return { forest, job };
}

describe('TreeHarvestGoal stand-cell and empty-path behavior (CAV-038)', () => {
  // -- AC-2: the empty-path skip guard ------------------------------------

  it('TC-GT1 (AC-4): an unreachable stand cell completes the goal once and cancels the forest job — no livelock', () => {
    // Arrange — the twin repro shape: the dwarf is on a disconnected cell, so
    // ShortestUnweightedPath returns [] for the fallback stand cell.
    // Pre-fix this re-Activated every frame forever (the livelock).
    const walkNodes = [new Vector3(9, 10, 0), new Vector3(13, 10, 0)];
    setupServices(walkNodes);
    const { forest, job } = makeReservedForest();
    const dwarf = makeDwarf(8, 10);
    const goal = job.Work(dwarf) as TreeHarvestGoal;
    expect(goal).toBeInstanceOf(TreeHarvestGoal);
    expect(goal.target).toEqual(new Vector3(9, 10, 0)); // LEFT fallback stand cell

    // Act — a bounded loop (pre-fix this never completes).
    let runs = 0;
    while (!goal.completed && runs < 25) {
      goal.Run(0.2);
      runs++;
    }

    // Assert — completed once, and the forest's doomed job is released so the
    // forest can re-plan (idle reservations cleared, job removed).
    expect(goal.completed).toBe(true);
    expect(JobService.Instance.jobs).toHaveLength(0);
    const idle = forest.sections.find(section => section.id !== goal.sectionId)!;
    expect(idle.reservedJobId).toBeNull();
    expect(forest.sections.find(section => section.id === goal.sectionId)!.IsHarvesting)
      .toBe(false);
  });

  it('TC-GT2 (AC-4/AC-1): the dwarf walks to the fallback stand cell, harvests 3 Logs, and stores them', () => {
    // Arrange — walk node left of the forest plus the dwarf's start cell; the
    // dwarf starts one cell further out so the walk leg is real
    // (Turn 90 → Walk → Turn 0).
    const walkNodes = [
      new Vector3(8, 10, 0),
      new Vector3(9, 10, 0),
      new Vector3(13, 10, 0),
    ];
    setupServices(walkNodes);
    const { forest, job } = makeReservedForest();
    const storage = new SmallStorageHouse(new Vector3(9, 10, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);
    const dwarf = makeDwarf(8, 10);
    const goal = job.Work(dwarf) as TreeHarvestGoal;
    const sectionId = goal.sectionId;

    // Act — integrate the returned velocity like Dwarf.Tick and drive the
    // harvest through the forest (the goal pairs with Tree.TickHarvest).
    let guard = 0;
    while (!goal.completed && guard < 4000) {
      const velocity = goal.Run(0.2);
      dwarf.position.x += velocity.x * dwarf.direction.x;
      dwarf.position.y += velocity.y * dwarf.direction.y;
      forest.Tick(0.2);
      guard++;
    }

    // Assert
    expect(guard).toBeLessThan(4000);
    expect(goal.completed).toBe(true);
    expect(forest.sections.some(section => section.id === sectionId)).toBe(false);
    expect(InventoryService.Instance.Count(storage, ItemIds.Log)).toBe(3);
    expect(dwarf.carriedCount).toBe(0);
  });

  // -- Existing guards, now pinned for the ratchet -------------------------

  it('TC-GT3: a harvested-by-another-dwarf section completes the goal at arrival', () => {
    // Arrange — construct the goal first (the constructor needs the section),
    // then let a rival dwarf standing on the SAME stand cell finish the
    // goal's own section. At arrival TryStartHarvest fails but
    // IsSectionHarvestComplete is true → the goal completes without work.
    const walkNodes = [new Vector3(9, 10, 0), new Vector3(13, 10, 0)];
    setupServices(walkNodes);
    const { forest, job } = makeReservedForest();
    const dwarf = makeDwarf(9, 10);
    const goal = job.Work(dwarf) as TreeHarvestGoal;
    const sectionId = goal.sectionId;
    const rival = makeDwarf(9, 10);
    expect(forest.TryStartHarvest(sectionId, job.id, rival)).toBe(true);
    forest.Tick(60);
    expect(forest.IsSectionHarvestComplete(sectionId)).toBe(true);
    expect(rival.carriedCount).toBe(3); // the rival did the work

    // Act
    goal.Run(0.2);
    goal.Run(0.2);

    // Assert — completed without any harvest work by OUR dwarf.
    expect(goal.completed).toBe(true);
    expect(dwarf.carriedCount).toBe(0);
  });

  it('TC-GT4: an absorbed forest completes the goal at arrival', () => {
    // Arrange
    const walkNodes = [new Vector3(9, 10, 0), new Vector3(13, 10, 0)];
    setupServices(walkNodes);
    const { forest, job } = makeReservedForest();
    const survivor = new TreeForest(new Vector3(20, 10, 0), () => null);
    survivor.BuildObject();
    survivor.Absorb(forest);
    const dwarf = makeDwarf(9, 10);
    const goal = job.Work(dwarf) as TreeHarvestGoal;

    // Act
    goal.Run(0.2);
    goal.Run(0.2);

    // Assert — the absorbed branch completes without any harvest work.
    expect(goal.completed).toBe(true);
  });

  it('TC-GT5: a cancelled harvest job completes the goal at arrival', () => {
    // Arrange
    const walkNodes = [new Vector3(9, 10, 0), new Vector3(13, 10, 0)];
    setupServices(walkNodes);
    const { forest, job } = makeReservedForest();
    const dwarf = makeDwarf(9, 10);
    const goal = job.Work(dwarf) as TreeHarvestGoal;
    forest.CancelHarvestJob();

    // Act
    goal.Run(0.2);
    goal.Run(0.2);

    // Assert — the !IsHarvestJobActive branch completes without any harvest.
    expect(goal.completed).toBe(true);
  });

  it('TC-GT6: a single remaining mature section completes the goal at arrival', () => {
    // Arrange — the reserve-one rule's terminal state.
    const walkNodes = [new Vector3(9, 10, 0), new Vector3(13, 10, 0)];
    setupServices(walkNodes);
    const { forest, job } = makeReservedForest();
    const dwarf = makeDwarf(9, 10);
    const goal = job.Work(dwarf) as TreeHarvestGoal;
    forest.sections.forEach(section => {
      if (section.id !== goal.sectionId)
        section.frame = 0;
    });

    // Act
    goal.Run(0.2);
    goal.Run(0.2);

    // Assert — the MatureSectionCount <= 1 branch completes.
    expect(goal.completed).toBe(true);
  });

  it('TC-GT7: an arrival whose TryStartHarvest fails keeps the goal pending (no fake completion)', () => {
    // Arrange — the dwarf arrives carrying goods, so TryStartHarvest rejects;
    // Run one drains the walk leg, Run two lands in the arrival branch.
    const walkNodes = [new Vector3(9, 10, 0), new Vector3(13, 10, 0)];
    setupServices(walkNodes);
    const { forest, job } = makeReservedForest();
    const dwarf = makeDwarf(9, 10, ItemIds.Stone, 1);
    const goal = job.Work(dwarf) as TreeHarvestGoal;

    // Act
    goal.Run(0.2);
    goal.Run(0.2);

    // Assert — the else arm keeps the goal open.
        expect(goal.completed).toBe(false);
  });

  it('TC-GT8: a stale first path re-activates the walk — and the honest graph completes the harvest', () => {
    // Arrange — the graph double "lies" once (returns a two-node path ending
    // LEFT of the target): the walk legs strand the dwarf at (8,10), so the
    // goal re-Activates (the pre-existing else branch) and the honest second
    // query yields a RIGHTWARD walk to the stand cell; the harvest completes.
    const walkNodes = [new Vector3(8, 10, 0), new Vector3(9, 10, 0)];
    setupServices(walkNodes);
    let pathQueries = 0;
    (MapService as any).Instance.paths.ShortestUnweightedPath =
      jest.fn((from: Vector3, to: Vector3) => {
        pathQueries++;
        if (pathQueries === 1)
          return [node(new Vector3(8, 10, 0)), node(new Vector3(8, 10, 0))]; // the stale lie
        const has = (p: Vector3) =>
          walkNodes.some(walk => walk.x === p.x && walk.y === p.y);
        if (!has(from) || !has(to))
          return [];
        return from.x === to.x && from.y === to.y
          ? [node(to)]
          : [node(from), node(to)];
      });
    const { forest, job } = makeReservedForest();
    const storage = new SmallStorageHouse(new Vector3(9, 10, 0));
    storage.state = 4;
    (EntityService as any).Instance.buildings.push(storage);
    const dwarf = makeDwarf(8, 10);
    const goal = job.Work(dwarf) as TreeHarvestGoal;
    const sectionId = goal.sectionId;

    // Act — drive the full journey: stale legs, re-activation, honest walk,
    // harvest ticks, storage trip.
    let guard = 0;
    while (!goal.completed && guard < 400) {
      const velocity = goal.Run(0.6);
      dwarf.position.x += velocity.x * dwarf.direction.x;
      dwarf.position.y += velocity.y * dwarf.direction.y;
      forest.Tick(0.6);
      guard++;
    }

    // Assert — the re-activation happened (the stale query + the honest
    // walk query; the third is the storage trip's own path query) and the
    // goal still completed with the full harvest reward stored.
    expect(guard).toBeLessThan(400);
    expect(pathQueries).toBe(3);
    expect(goal.completed).toBe(true);
    expect(forest.sections.some(section => section.id === sectionId)).toBe(false);
    expect(InventoryService.Instance.Count(storage, ItemIds.Log)).toBe(3);
    expect(dwarf.carriedCount).toBe(0);
  });
});
