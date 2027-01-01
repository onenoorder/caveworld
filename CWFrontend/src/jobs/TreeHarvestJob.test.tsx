import { Vector3 } from 'three';
import { EntityService, InventoryService, JobService, MapService, TextureService } from '_services/index';
import { SmallStorageHouse, Tree, TreeForest } from '_buildings/index';
import { TreeHarvestGoal } from '_goals/index';
import { TreeHarvestJob } from '_jobs/index';
import { IDwarf } from '_entities/dwarfs/index';
import { ItemIds } from '_utilities/Enums';

function setupServices() {
  const textureStates: number[] = [];
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn(() => fakeTexture),
    GetBuildingTextureWithState: jest.fn((_name: string, state: number) => {
      textureStates.push(state);
      return fakeTexture;
    }),
  };
  (EntityService as any).Instance = {
    buildings: [],
    GetSeedCells: jest.fn(() => []),
    EnqueueSeed: jest.fn(),
    RemoveTreeSection: jest.fn((forest: TreeForest, sectionId: number) =>
      forest.RemoveSection(sectionId) !== null),
  };
    (MapService as any).Instance = {
    CanPlace: jest.fn(() => true),
    Free: jest.fn(),
    // The test graph treats every section position as walkable so harvesting
    // can route directly to the selected tree.
    // The path double mirrors Graph.ShortestUnweightedPath for the on-target
    // dwarf: a same-cell query yields the single-node path, never [].
    paths: {
      HasPosition: jest.fn(() => true),
      ShortestUnweightedPath: jest.fn((from: Vector3, to: Vector3) =>
        [from, to].map(position => ({
          position: position.clone(),
          EqualsPosition: (other: Vector3) =>
            other.x === position.x && other.y === position.y,
        }))),
    },
  };
  JobService.Setup();
  InventoryService.Setup();
  return textureStates;
}

function makeDwarf(): IDwarf {
  return {
    position: new Vector3(10, 10, 0),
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

describe('Tree forest harvesting', () => {
  let textureStates: number[];

  beforeEach(() => {
    textureStates = setupServices();
  });

  it('grows each tree independently at the normal rate and creates one job at maturity', () => {
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);

    forest.Tick(899);
    expect(forest.sections[0].frame).toBe(14);
    expect(forest.sections[1].frame).toBe(14);
    expect(JobService.Instance.jobs).toHaveLength(0);

    forest.Tick(1);
    expect(forest.MatureSectionCount).toBe(3);
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    expect(job.forest).toBe(forest);
    expect(job.tasks.Size()).toBe(2);
    expect(new Set(job.sectionIds).size).toBe(2);
  });

  it('prioritizes outer tree sections and leaves the center unreserved', () => {
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(10, 13, 0),
      new Vector3(10, 16, 0),
      new Vector3(10, 19, 0),
      new Vector3(10, 22, 0),
    ]);
    forest.Tick(900);

    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    const selected = job.sectionIds.map(id =>
      forest.sections.find(section => section.id === id) as Tree);

    expect(selected).toHaveLength(4);
    expect(selected.map(section => section.position.y)).toEqual([10, 22, 13, 19]);
  });

  it('keeps the mature visual unchanged for the full 60-second harvest, then removes the tree and grants 3 Logs (CAV-027 yield flip)', () => {
    const forest = makePlantedForest([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    forest.Tick(900);
    const job = JobService.Instance.jobs[0] as TreeHarvestJob;
    const dwarf = makeDwarf();
    const goal = job.Work(dwarf) as TreeHarvestGoal;
    const storage = new SmallStorageHouse(goal.target.clone());
    storage.state = 4;
    // Keep the storage door on the harvest target so this test isolates
    // harvesting and depositing from travel-path behavior.
    storage.door = 0;
    EntityService.Instance.buildings.push(storage);
    const sectionId = goal.sectionId;
    const visualStateCount = textureStates.length;

    goal.Run(0);
    goal.Run(0);
    forest.Tick(Tree.HarvestSeconds - 1);
    goal.Run(Tree.HarvestSeconds - 1);

    expect(forest.sections.some(section => section.id === sectionId)).toBe(true);
    expect(dwarf.carriedCount).toBe(0);
    expect(textureStates).toHaveLength(visualStateCount);

    forest.Tick(1);
    goal.Run(1);

    expect(dwarf.carriedItem).toBe(ItemIds.Log);
    expect(dwarf.carriedCount).toBe(3);
    expect(forest.sections.some(section => section.id === sectionId)).toBe(false);
    expect(forest.sections).toHaveLength(2);
    for (let index = 0; index < 6 && !goal.completed; index++)
      goal.Run(0.3);

    expect(goal.completed).toBe(true);
    expect(dwarf.carriedCount).toBe(0);
        expect(InventoryService.Instance.Count(storage, ItemIds.Log)).toBe(3);
    forest.Tick(Tree.HarvestSeconds);
    expect(dwarf.carriedCount).toBe(0);
    expect(InventoryService.Instance.Count(storage, ItemIds.Log)).toBe(3);
  });

  it('only enqueues seeds beside mature trees', () => {
    const youngOnlyCell = new Vector3(21, 10, 0);
    const forest = new TreeForest(
      new Vector3(10, 10, 0),
      () => youngOnlyCell);
    forest.BuildObject();
    forest.Plant();
    forest.AddSeededSection(new Vector3(20, 10, 0));
    forest.sections[0].frame = Tree.MatureFrame;
    forest.sections[0].growthElapsedSincePlanted = Tree.MatureFrame * 60;

    forest.Tick(450);
    expect(EntityService.Instance.EnqueueSeed).not.toHaveBeenCalled();

    const matureTreeCell = new Vector3(11, 10, 0);
    forest.seedCellSource = () => matureTreeCell;
    forest.Tick(60);

    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledTimes(1);
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledWith(forest, matureTreeCell);
  });

  it('does not burst several seed rolls from a single large simulation tick', () => {
    const matureTreeCell = new Vector3(11, 10, 0);
    const forest = new TreeForest(new Vector3(10, 10, 0), () => matureTreeCell);
    forest.BuildObject();
    forest.Plant();
    forest.AddSeededSection(new Vector3(12, 10, 0));

    forest.Tick(900);

    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledTimes(1);
    expect(EntityService.Instance.EnqueueSeed).toHaveBeenCalledWith(forest, matureTreeCell);
  });
});
